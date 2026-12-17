/** Glisse-inspired rounded-bezel optics. Attribution: THIRD_PARTY_NOTICES.md. */
export type GlassShape = {
    width: number;
    height: number;
    radius: number;
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
// Glisse's normalized Snell-law bevel profile: flat in the middle, strongest at the rim.
const bezel = (() => {
    const profile = new Float32Array(256);
    let maximum = 0;
    for (let i = 0; i < profile.length; i++) {
        const t = Math.max(.004, i / (profile.length - 1));
        const surface = (1 - (1 - t) ** 4) ** .25;
        const incident = Math.atan((1 - t) ** 3 / surface ** 3);
        const refracted = Math.asin(Math.sin(incident) / 1.5);
        profile[i] = Math.tan(incident - refracted) * (.6 + surface);
        maximum = Math.max(maximum, profile[i]);
    }
    return profile.map(value => value / maximum);
})();
/** Grayscale X/Y maps avoid wide-gamut colour conversion changing the bend. */
export function createGlassMaps(shape: GlassShape, density = 1, deep = false) {
    const { width, height } = shape;
    const radius = clamp(shape.radius, 0, Math.min(width, height) / 2);
    const columns = Math.max(1, Math.round(width * density)), rows = Math.max(1, Math.round(height * density));
    const across = new Uint8ClampedArray(columns * rows * 4), down = new Uint8ClampedArray(across.length), rim = new Uint8ClampedArray(across.length);
    across.fill(128);
    down.fill(128);
    const depth = Math.min(Math.min(width, height) * (deep ? .30 : .24), deep ? 46 : 22), round = Math.max(radius, depth), reach = Math.min(depth * .9, deep ? 36 : 18);
    for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++) {
            const x = (column + .5) / columns * width - width / 2, y = (row + .5) / rows * height - height / 2;
            const qx = Math.abs(x) - width / 2 + radius, qy = Math.abs(y) - height / 2 + radius;
            const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
            const inside = -distance, i = (row * columns + column) * 4;
            if (inside < 0)
                continue;
            const ax = Math.abs(x) - width / 2 + round, ay = Math.abs(y) - height / 2 + round;
            let nx = 0, ny = 0;
            if (ax > 0 && ay > 0) {
                const length = Math.hypot(ax, ay);
                nx = Math.sign(x) * ax / length;
                ny = Math.sign(y) * ay / length;
            }
            else if (ax > ay)
                nx = Math.sign(x);
            else
                ny = Math.sign(y);
            if (inside < depth) {
                const at = clamp(inside / depth, 0, 1) * (bezel.length - 1), lower = Math.floor(at);
                const amount = bezel[lower] + (bezel[Math.min(lower + 1, 255)] - bezel[lower]) * (at - lower);
                const dx = Math.round(128 - nx * amount * 127), dy = Math.round(128 - ny * amount * 127);
                across[i] = across[i + 1] = across[i + 2] = dx;
                down[i] = down[i + 1] = down[i + 2] = dy;
            }
            // Upper-left key light, lower-right reflection, following the rounded normal.
            const facing = Math.abs(nx + ny), along = inside / (1.22 * Math.sqrt(Math.max(1, facing)));
            if (along < 1) {
                rim[i] = rim[i + 1] = rim[i + 2] = 255;
                rim[i + 3] = Math.round(255 * Math.min(1, facing) ** 1.5 * (1 - along ** 1.5) * clamp((inside + .5 / density) * density, 0, 1));
            }
        }
    return { columns, rows, across, down, rim, reach };
}
const installed = new WeakSet<Document>();
export function installLiquidGlass(doc: Document = document) {
    if (installed.has(doc))
        return;
    installed.add(doc);
    const win = doc.defaultView;
    if (!win || !win.ResizeObserver || !win.MutationObserver)
        return;
    const selector = '.glass-control, .post-card';
    const sceneSupported = win.CSS?.supports('filter', 'url("#glass")');
    const reduced = win.matchMedia('(prefers-reduced-transparency: reduce)');
    const contrast = win.matchMedia('(prefers-contrast: more)');
    // As in Glisse, only Chromium supports SVG filters on the live DOM backdrop.
    const refracts = /Chrom(?:e|ium)\//.test(win.navigator.userAgent) && win.CSS?.supports('backdrop-filter', 'blur(1px)');
    const namespace = 'http://www.w3.org/2000/svg';
    const known = new Map<HTMLElement, {
        key: string;
        filter: SVGElement | null;
    }>();
    const cache = new Map<string, {
        across: string;
        down: string;
        rim: string;
        reach: number;
    }>();
    let root: SVGSVGElement | undefined, defs: SVGDefsElement | undefined, next = 0, frame = 0;
    const svg = (name: string, attributes: Record<string, string>) => {
        const element = doc.createElementNS(namespace, name);
        for (const [key, value] of Object.entries(attributes))
            element.setAttribute(key, value);
        return element;
    };
    const clear = (element: HTMLElement) => {
        known.get(element)?.filter?.remove();
        known.delete(element);
        element.style.removeProperty('--glass-optical-filter');
        element.style.removeProperty('--glass-rim-image');
        element.style.removeProperty('--glass-scene-filter');
        element.removeAttribute('data-glass-scene');
        for (const key of ['--scene-width','--scene-height','--scene-x','--scene-y']) element.style.removeProperty(key);
        element.removeAttribute('data-glass-rim');
    };
    let positionFrame = 0;
    const positionScene = () => {
        positionFrame = 0;
        if (doc.hidden) return;
        const width = doc.documentElement.clientWidth || win.innerWidth;
        const height = win.innerHeight;
        const surfaces = [...known.keys()].filter(element => element.hasAttribute('data-glass-scene') && element.isConnected);
        // Read positions together, then write. Scroll never regenerates maps.
        const positions = surfaces.map(element => ({element, rect: element.getBoundingClientRect()}));
        for (const {element, rect} of positions) {
            element.style.setProperty('--scene-width', width + 'px');
            element.style.setProperty('--scene-height', height + 'px');
            element.style.setProperty('--scene-x', -rect.left + 'px');
            element.style.setProperty('--scene-y', -rect.top + 'px');
        }
    };
    const schedulePosition = () => {
        if (!positionFrame) positionFrame = win.requestAnimationFrame(positionScene);
    };
    const refresh = () => {
        frame = 0;
        for (const element of known.keys())
            if (!element.isConnected || reduced.matches || contrast.matches) {
                resize.unobserve(element);
                clear(element);
            }
        if (reduced.matches || contrast.matches || doc.hidden)
            return;
        if (!root?.isConnected) {
            root = svg('svg', { 'aria-hidden': 'true', focusable: 'false', class: 'liquid-glass-filters' }) as SVGSVGElement;
            defs = svg('defs', {}) as SVGDefsElement;
            root.appendChild(defs);
            doc.body?.appendChild(root);
            for (const element of [...known.keys()])
                clear(element);
        }
        for (const element of doc.querySelectorAll<HTMLElement>(selector)) {
            resize.observe(element);
            const style = win.getComputedStyle(element), width = element.offsetWidth, height = element.offsetHeight;
            if (width < 8 || height < 8 || width * height > 240000) {
                clear(element);
                continue;
            }
            const corner = style.borderTopLeftRadius;
            const radius = clamp(corner.endsWith('%') ? Math.min(width,height)*parseFloat(corner)/100 : parseFloat(corner) || 0, 0, Math.min(width, height) / 2);
            const density = Math.min(win.devicePixelRatio || 1, 2, 900 / width, 400 / height);
            // Reading surfaces retain native frosting; small controls carry the lens.
            const scene = !!sceneSupported && element.hasAttribute('data-scene-lens');
            const deep = element.dataset.glassDepth === 'deep';
            const bends = scene || (refracts && element.classList.contains('glass-control') && !element.closest('.glass'));
            const blur = parseFloat(style.getPropertyValue('--material-blur')) || 3;
            const key = [width, height, radius, density.toFixed(2), bends, blur, scene, deep].join(':');
            if (known.get(element)?.key === key)
                continue;
            clear(element);
            let pictures = cache.get(key);
            if (!pictures) {
                const maps = createGlassMaps({ width, height, radius }, density, deep);
                const canvas = doc.createElement('canvas');
                canvas.width = maps.columns;
                canvas.height = maps.rows;
                const context = canvas.getContext('2d');
                if (!context)
                    continue;
                const encode = (data: Uint8ClampedArray) => { const image = context.createImageData(maps.columns, maps.rows); image.data.set(data); context.putImageData(image, 0, 0); return canvas.toDataURL(); };
                pictures = { across: bends ? encode(maps.across) : '', down: bends ? encode(maps.down) : '', rim: encode(maps.rim), reach: maps.reach };
                cache.set(key, pictures);
                if (cache.size > 24)
                    cache.delete(cache.keys().next().value!);
            }
            element.style.setProperty('--glass-rim-image', `url("${pictures.rim}")`);
            element.setAttribute('data-glass-rim', '');
            let filter: SVGElement | null = null;
            if (bends) {
                const id = `liquid-glass-${++next}`;
                const bounds = { x: '0', y: '0', width: String(width), height: String(height) };
                filter = svg('filter', { id, ...bounds, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
                // Keep blur and displacement in one graph, with explicit bounds
                // for the live backdrop.
                filter.appendChild(svg('feGaussianBlur', { ...bounds, in: 'SourceGraphic', stdDeviation: String(blur), result: 'frost' }));
                for (const [direction, picture] of [['x', pictures.across], ['y', pictures.down]]) {
                    filter.appendChild(svg('feImage', { href: picture, ...bounds, preserveAspectRatio: 'none', result: `map-${direction}` }));
                    filter.appendChild(svg('feDisplacementMap', { ...bounds, in: direction === 'x' ? 'frost' : 'bend-x', in2: `map-${direction}`, scale: String(2 * pictures.reach), xChannelSelector: direction === 'x' ? 'R' : 'A', yChannelSelector: direction === 'y' ? 'R' : 'A', result: `bend-${direction}` }));
                }
                defs!.appendChild(filter);
                if(scene) {
                    element.style.setProperty('--glass-scene-filter', `url("#${id}")`);
                    element.setAttribute('data-glass-scene','');
                } else element.style.setProperty('--glass-optical-filter', `url("#${id}")`);
            }
            known.set(element, { key, filter });
        }
        positionScene();
    };
    const schedule = () => { if (!frame)
        frame = win.requestAnimationFrame(() => { try {
            refresh();
        }
        catch {
            for (const element of [...known.keys()]) {
                resize.unobserve(element);
                clear(element);
            }
        } }); };
    const resize = new win.ResizeObserver(schedule);
    const mutations = new win.MutationObserver(records => {
        if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node => node instanceof win.Element && (node.matches(selector) || node.querySelector(selector)))))
            schedule();
    });
    mutations.observe(doc.documentElement, { childList: true, subtree: true });
    doc.addEventListener('astro:page-load', schedule);
    doc.addEventListener('visibilitychange', schedule);
    win.addEventListener('pageshow', schedule);
    win.addEventListener('scroll', schedulePosition, {passive:true});
    win.addEventListener('resize', schedule);
    win.addEventListener('lang-changed', schedule);
    doc.addEventListener('astro:after-swap', schedule);
    reduced.addEventListener('change', schedule);
    contrast.addEventListener('change', schedule);
    void doc.fonts?.ready.then(schedule);
    schedule();
}
