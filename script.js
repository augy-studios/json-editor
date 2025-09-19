(() => {
    const ACCENT = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#99ff99';

    /**
     * Simple in-memory state with undo/redo
     */
    const State = (() => {
        const stack = []; // history
        const future = []; // redo
        let data = {
            "name": "My Project",
            "version": 1,
            "items": ["example"]
        };

        function snapshot() {
            return JSON.parse(JSON.stringify(data));
        }

        function set(next, pushHistory = true) {
            if (pushHistory) stack.push(snapshot());
            data = next;
            localStorage.setItem('friendly-json', JSON.stringify(data));
            render();
        }

        function get() {
            return data;
        }

        function loadSaved() {
            try {
                const raw = localStorage.getItem('friendly-json');
                if (raw) {
                    data = JSON.parse(raw);
                }
            } catch (e) {
                /* ignore */ }
        }

        function undo() {
            if (stack.length) {
                future.push(snapshot());
                data = stack.pop();
                render();
            }
        }

        function redo() {
            if (future.length) {
                stack.push(snapshot());
                data = future.pop();
                render();
            }
        }
        return {
            set,
            get,
            undo,
            redo,
            loadSaved
        };
    })();

    /** UI Refs */
    const el = {
        tree: document.getElementById('tree'),
        fields: document.getElementById('fields'),
        problems: document.getElementById('problems'),
        path: document.getElementById('path'),
        raw: document.getElementById('raw'),
        autoValidate: document.getElementById('auto-validate'),
        tabs: document.querySelectorAll('.tab'),
        panels: {
            simple: document.getElementById('panel-simple'),
            advanced: document.getElementById('panel-advanced')
        },
        buttons: {
            addRoot: document.getElementById('btn-add-root'),
            addField: document.getElementById('btn-add-field'),
            addList: document.getElementById('btn-add-list'),
            addObject: document.getElementById('btn-add-object'),
            undo: document.getElementById('btn-undo'),
            redo: document.getElementById('btn-redo'),
            new: document.getElementById('btn-new'),
            save: document.getElementById('btn-save'),
            reset: document.getElementById('btn-reset'),
            pretty: document.getElementById('btn-pretty'),
            compact: document.getElementById('btn-compact'),
            applyRaw: document.getElementById('btn-apply-raw')
        },
        fileInput: document.getElementById('file-input')
    };

    // Application path (breadcrumb) to current node
    let currentPath = []; // array of keys/indexes
    // Always point to root by default
    setTimeout(() => {
        currentPath = [];
    }, 0);

    function atPath(obj, path) {
        return path.reduce((o, k) => (o == null ? o : o[k]), obj);
    }

    function setAtPath(obj, path, value) {
        if (!path.length) return value; // replace root
        const last = path.at(-1);
        const parent = atPath(obj, path.slice(0, -1));
        parent[last] = value;
        return obj;
    }

    /**
     * Render tree (left) and fields (right)
     */
    function renderTree() {
        const root = State.get();
        el.tree.innerHTML = '';
        const rootNode = makeNode('(root)', root);
        el.tree.appendChild(rootNode);

        function makeNode(label, value, path = []) {
            const node = document.createElement('div');
            node.className = 'node';
            node.setAttribute('role', 'treeitem');
            const kind = Array.isArray(value) ? 'list' : (value !== null && typeof value === 'object' ? 'section' : 'field');
            node.innerHTML = `<span class="label">${escapeHtml(label)}</span><span class="kind">${kind}</span>`;
            node.addEventListener('click', () => {
                currentPath = path;
                updateActiveNode(node);
                renderFields();
            });
            // children
            if (kind !== 'field') {
                const entries = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
                for (const [k, v] of entries) {
                    const child = makeNode(k, v, path.concat(k));
                    child.style.marginLeft = '14px';
                    el.tree.appendChild(child);
                }
            }
            return node;
        }

        function updateActiveNode(active) {
            for (const n of el.tree.querySelectorAll('.node')) n.classList.remove('active');
            active.classList.add('active');
        }
        // default selection
        setTimeout(() => {
            const first = el.tree.querySelector('.node');
            if (first) {
                first.click();
            }
        }, 0);
    }

    function renderFields() {
        const root = State.get();
        const target = atPath(root, currentPath) ?? root;
        const isArray = Array.isArray(target);
        const isObject = !isArray && target !== null && typeof target === 'object';
        const isLeaf = !isArray && !isObject;

        // breadcrumb
        el.path.textContent = 'Location: ' + (currentPath.length ? ['root', ...currentPath].join(' » ') : 'root');

        // simple panel
        el.fields.innerHTML = '';

        if (isLeaf) {
            // turn leaf into editable field
            const row = fieldRow(currentPath.at(-1) ?? '(root)', String(target), typeof target, (nextVal, nextType) => {
                applyEditLeaf(nextVal, nextType);
            }, false);
            el.fields.appendChild(row);
            return;
        }

        // object or array
        const entries = isArray ? target.map((v, i) => [i, v]) : Object.entries(target);
        for (const [k, v] of entries) {
            const t = Array.isArray(v) ? 'list' : (v !== null && typeof v === 'object' ? 'section' : typeof v);
            if (t === 'section' || t === 'list') {
                const row = nestedRow(k, t, () => {
                    currentPath = currentPath.concat(k);
                    renderFields();
                    renderTree();
                }, () => removeKey(k));
                el.fields.appendChild(row);
            } else {
                const row = fieldRow(k, String(v), typeof v, (nextVal, nextType, nextKey) => {
                    applyEdit(k, nextVal, nextType, nextKey);
                }, true, () => removeKey(k));
                el.fields.appendChild(row);
            }
        }
    }

    function nestedRow(key, kind, onOpen, onDelete) {
        const wrap = document.createElement('div');
        wrap.className = 'field-row';
        wrap.innerHTML = `
      <div class="label"><strong>${escapeHtml(String(key))}</strong></div>
      <div class="value" aria-hidden="true">(${kind === 'list' ? 'List' : 'Section'})</div>
      <div class="type" aria-hidden="true"></div>
      <div class="row-actions">
        <button class="icon-btn" title="Open">Open</button>
        <button class="icon-btn" title="Delete">Delete</button>
      </div>`;
        const [btnOpen, btnDelete] = wrap.querySelectorAll('.icon-btn');
        btnOpen.addEventListener('click', onOpen);
        btnDelete.addEventListener('click', onDelete);
        return wrap;
    }

    function fieldRow(key, value, type, onCommit, showKey = true, onDelete) {
        const types = ['string', 'number', 'boolean', 'null'];
        const row = document.createElement('div');
        row.className = 'field-row';
        row.innerHTML = `
      ${showKey ? `<input class="key" placeholder="name" value="${escapeAttr(String(key))}">` : `<div class="label"><strong>${escapeHtml(String(key))}</strong></div>`}
      <input class="value" placeholder="value" value="${escapeAttr(String(value))}">
      <select class="type">${types.map(t=>`<option value="${t}" ${t===type?'selected':''}>${t}</option>`).join('')}</select>
      <div class="row-actions">
        ${onDelete ? '<button class="icon-btn" title="Delete">Delete</button>' : ''}
      </div>
    `;
        const keyEl = row.querySelector('.key');
        const valEl = row.querySelector('.value');
        const typeEl = row.querySelector('.type');

        function commit() {
            onCommit(valEl.value, typeEl.value, keyEl?.value);
        }
        valEl.addEventListener('change', commit);
        typeEl.addEventListener('change', commit);
        keyEl?.addEventListener('change', commit);
        if (onDelete) {
            row.querySelector('.icon-btn').addEventListener('click', onDelete);
        }
        return row;
    }

    function applyEdit(origKey, valueStr, type, newKeyOpt) {
        const root = State.get();
        const parent = atPath(root, currentPath);
        const value = coerce(valueStr, type);
        const newKey = sanitizeKey(newKeyOpt ?? origKey);

        if (Array.isArray(parent)) {
            // arrays: edit by index only (no key rename concept)
            parent[Number(origKey)] = value;
        } else {
            // objects: allow renaming
            if (newKey !== String(origKey)) {
                delete parent[origKey];
            }
            parent[newKey] = value;
        }
        State.set(root);
        validate();
        syncRaw();
        renderTree();
    }

    function applyEditLeaf(valueStr, type) {
        const root = State.get();
        const nextVal = coerce(valueStr, type);
        const next = setAtPath(structuredClone(root), currentPath, nextVal);
        State.set(next);
        validate();
        syncRaw();
        renderTree();
    }

    function removeKey(key) {
        const root = State.get();
        const parent = atPath(root, currentPath);
        if (Array.isArray(parent)) {
            parent.splice(Number(key), 1);
        } else {
            delete parent[key];
        }
        State.set(root);
        validate();
        syncRaw();
        renderTree();
    }

    function coerce(str, type) {
        switch (type) {
            case 'number':
                return Number(str || 0);
            case 'boolean':
                return ['true', '1', 'yes', 'on'].includes(String(str).toLowerCase());
            case 'null':
                return null;
            default:
                return String(str ?? '');
        }
    }

    function addField() {
        const root = State.get();
        const target = atPath(root, currentPath) || root; // fallback to root
        if (Array.isArray(target)) {
            target.push("");
        } else if (target && typeof target === 'object') {
            const base = 'newField';
            let i = 1;
            let name = base;
            while (Object.prototype.hasOwnProperty.call(target, name)) name = base + (++i);
            target[name] = '';
        }
        State.set(root);
        renderTree();
        validate();
        syncRaw();
    }

    function addList() {
        const root = State.get();
        const target = atPath(root, currentPath) || root; // fallback to root
        if (target && typeof target === 'object' && !Array.isArray(target)) {
            const name = suggestName(target, 'list');
            target[name] = [];
            State.set(root);
            renderTree();
            validate();
            syncRaw();
        }
    }

    function addObject() {
        const root = State.get();
        const target = atPath(root, currentPath) || root; // fallback to root
        if (target && typeof target === 'object' && !Array.isArray(target)) {
            const name = suggestName(target, 'section');
            target[name] = {};
            State.set(root);
            renderTree();
            validate();
            syncRaw();
        }
    }

    function suggestName(container, base) {
        let i = 1,
            name = base;
        while (Object.prototype.hasOwnProperty.call(container, name)) name = base + (++i);
        return name;
    }

    /** Validation (basic): checks JSON serializable & cycles */
    function validate() {
        const problems = [];
        // try serialize
        try {
            JSON.stringify(State.get());
        } catch (e) {
            problems.push('Could not convert to JSON: ' + e.message);
        }
        // show
        if (problems.length) {
            el.problems.classList.add('show');
            el.problems.innerHTML = problems.map(p => `• ${escapeHtml(p)}`).join('<br>');
        } else {
            el.problems.classList.remove('show');
            el.problems.innerHTML = '';
        }
    }

    /** Raw tab sync */
    function syncRaw() {
        el.raw.value = JSON.stringify(State.get(), null, 2);
    }

    /** File IO */
    el.fileInput.addEventListener('change', (ev) => {
        const file = ev.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const obj = JSON.parse(String(reader.result));
                State.set(obj);
                renderTree();
                syncRaw();
                validate();
            } catch (e) {
                alert('This file is not valid JSON.');
            }
        };
        reader.readAsText(file);
    });

    /** Buttons */
    el.buttons.addRoot.addEventListener('click', () => {
        currentPath = [];
        renderFields();
    });
    el.buttons.addField.addEventListener('click', addField);
    el.buttons.addList.addEventListener('click', addList);
    el.buttons.addObject.addEventListener('click', addObject);
    el.buttons.undo.addEventListener('click', State.undo);
    el.buttons.redo.addEventListener('click', State.redo);

    el.buttons.new.addEventListener('click', () => {
        currentPath = [];
        State.set({});
        renderTree();
        syncRaw();
        validate();
    });
    el.buttons.reset.addEventListener('click', () => {
        const example = {
            name: 'My Project',
            version: 1,
            items: ['example']
        };
        currentPath = [];
        State.set(example);
        renderTree();
        syncRaw();
        validate();
    });
    el.buttons.save.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(State.get(), null, 2)], {
            type: 'application/json'
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'data.json';
        a.click();
        URL.revokeObjectURL(a.href);
    });

    el.buttons.pretty.addEventListener('click', () => {
        try {
            el.raw.value = JSON.stringify(JSON.parse(el.raw.value), null, 2);
        } catch (e) {
            alert('Raw content is not valid JSON.');
        }
    });
    el.buttons.compact.addEventListener('click', () => {
        try {
            el.raw.value = JSON.stringify(JSON.parse(el.raw.value));
        } catch (e) {
            alert('Raw content is not valid JSON.');
        }
    });
    el.buttons.applyRaw.addEventListener('click', () => {
        try {
            const obj = JSON.parse(el.raw.value);
            State.set(obj);
            renderTree();
            validate();
        } catch (e) {
            alert('Raw content is not valid JSON.');
        }
    });

    /** Tabs */
    el.tabs.forEach(t => t.addEventListener('click', () => {
        el.tabs.forEach(x => x.classList.remove('active'));
        t.classList.add('active');
        const tab = t.dataset.tab;
        for (const k in el.panels) {
            el.panels[k].classList.remove('active');
        }
        el.panels[tab].classList.add('active');
    }));

    /** Keyboard shortcuts */
    window.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key.toLowerCase() === 's') {
            e.preventDefault();
            el.buttons.save.click();
        }
        if (e.ctrlKey && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            el.buttons.undo.click();
        }
        if (e.ctrlKey && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            el.buttons.redo.click();
        }
    });

    /** Helpers */
    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            '\'': '&#39;'
        } [c]));
    }

    function escapeAttr(s) {
        return escapeHtml(s).replace(/\n/g, '&#10;');
    }

    function sanitizeKey(key) {
        return String(key ?? '')
            .replace(/["']/g, '') // strip quotes
            .replace(/\s+/g, '_') // spaces → underscores
            .trim();
    }

    /** Boot */
    State.loadSaved();
    renderTree();
    renderFields();
    syncRaw();
    validate();
})();