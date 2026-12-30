// Tema Dux · matugen para Trilium de escritorio, leído de un archivo local.
//
// launch-trilium.sh lo carga con `electron --require`. Aplica
// ~/.cache/trilium-matugen/theme.css a la ventana y lo recarga cuando cambia:
// sin API, sin contraseña y sin tocar notas. Solo actúa si el tema elegido en
// Opciones → Apariencia es un «dux-matugen-*». Si algo falla, Trilium abre igual
// y queda el CSS guardado en la nota del tema.
"use strict";
try {
    const { app } = require("electron");
    const fs = require("fs");
    const os = require("os");
    const path = require("path");

    const CSS = process.env.TRILIUM_DUX_CSS || path.join(os.homedir(), ".cache/trilium-matugen/theme.css");
    const LOG = path.join(path.dirname(CSS), "complemento.log");
    const windows = new Set();
    let lastLog = "";

    fs.mkdirSync(path.dirname(CSS), { recursive: true });
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 65536) fs.unlinkSync(LOG);
    const log = (msg) => {
        if (msg === lastLog) return;
        lastLog = msg;
        fs.appendFile(LOG, `${new Date().toLocaleString("sv")} ${msg}\n`, () => {});
    };

    // Corre dentro de la página. adoptedStyleSheets va después de los <link>, así
    // que gana a la nota del tema con la misma especificidad.
    const inPage = (css) => {
        const dux = (window.__duxTema ??= { sheet: new CSSStyleSheet() });
        dux.sheet.replaceSync(css);
        dux.apply ??= () => {
            const glob = window.glob || {};
            const on = glob.device !== "print" && /^dux-matugen-/.test(glob.theme || "");
            const others = document.adoptedStyleSheets.filter((s) => s !== dux.sheet);
            const present = others.length !== document.adoptedStyleSheets.length;
            if (on !== present) document.adoptedStyleSheets = on ? [...others, dux.sheet] : others;
            return on && getComputedStyle(document.documentElement).getPropertyValue("--m3-primary").trim();
        };
        // Cambiar de tema en Opciones reemplaza los <link> del <head>.
        if (!dux.observer) {
            dux.observer = new MutationObserver(() => dux.apply());
            dux.observer.observe(document.head, { childList: true });
        }
        return dux.apply();
    };

    const isTrilium = (url) => /^(trilium-app:\/\/app|http:\/\/(localhost|127\.0\.0\.1):\d+)\//.test(url);

    const paint = async (wc) => {
        try {
            if (wc.isDestroyed() || !isTrilium(wc.getURL())) return;
            const css = await fs.promises.readFile(CSS, "utf8");
            if (!css.trim()) return;
            const on = await wc.executeJavaScript(`(${inPage})(${JSON.stringify(css)})`);
            // Al abrir, la página aún no sabe su tema: el observador lo activa después.
            log(on ? `aplicado, --m3-primary ${on}` : "cargado; se activa si el tema elegido es dux-matugen-*");
            lastLog = "";
        } catch (e) {
            log(`error: ${e.message}`);
        }
    };

    app.on("web-contents-created", (_event, wc) => {
        if (wc.getType() !== "window") return;
        windows.add(wc);
        wc.on("dom-ready", () => paint(wc));
        wc.once("destroyed", () => windows.delete(wc));
    });

    // Se vigila la carpeta: el archivo se reemplaza entero (rename) en cada cambio.
    let timer;
    fs.watch(path.dirname(CSS), (_event, name) => {
        if (name !== path.basename(CSS)) return;
        clearTimeout(timer);
        timer = setTimeout(() => windows.forEach(paint), 200);
    }).on("error", (e) => log(`error: ${e.message}`));
} catch (e) {
    console.error("[dux-tema]", e);
}
