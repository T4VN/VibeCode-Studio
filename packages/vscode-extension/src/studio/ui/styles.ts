/** Shapes and spacing. Every colour comes from pageColorsCss(). */
export const STUDIO_CSS = `
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; height: 100vh; display: flex; flex-direction: column; background: var(--vb-surface-soft); background: color-mix(in srgb, var(--vb-bg) 94%, var(--vb-accent-text)); color: var(--vb-text); font: 400 15px/1.5 var(--vscode-font-family, system-ui), sans-serif; }
h1, h2, p, ul { margin: 0; padding: 0; }
h1, h2, strong { color: var(--vb-bright); font-weight: 600; }
h1 { font-size: 30px; line-height: 1.2; letter-spacing: -.02em; text-wrap: balance; }
h1.big { font-size: clamp(30px, 5vw, 44px); line-height: 1.15; }
h2 { font-size: 18px; line-height: 1.35; }
h2.small { font-size: 15px; margin-bottom: 8px; }
ul { list-style: none; }
.muted { color: var(--vb-muted); font-size: 14px; line-height: 1.55; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.spread { justify-content: space-between; }
.center { justify-content: center; }
.grow { flex: 1 1 240px; min-width: 0; }
.stack { display: flex; flex-direction: column; gap: 16px; }
.card { background: var(--vb-surface); border: 1px solid var(--vb-border); border-radius: 18px; }
.pad { padding: 18px; }
.path { overflow-wrap: anywhere; }
.b { min-height: 44px; display: inline-flex; gap: 8px; align-items: center; justify-content: center; padding: 0 16px; border: 1px solid transparent; border-radius: 12px; background: transparent; color: var(--vb-bright); font: inherit; font-size: 14px; font-weight: 500; line-height: 1.3; cursor: pointer; }
.b svg { flex: none; }
.b.main { background: var(--vb-accent); border-color: var(--vb-accent-line); color: var(--vb-on-accent); font-weight: 600; }
.b.main:hover { background: var(--vb-accent-hover); }
.b.line { background: var(--vb-surface); border-color: var(--vb-border-strong); }
.b.quiet { color: var(--vb-muted); padding: 0 12px; }
.b.link, .inline { color: var(--vb-accent-text); }
.b.line:hover, .b.quiet:hover, .recent:hover, .file:hover { background: var(--vb-hover); }
.b.icon { width: 44px; padding: 0; }
.b.chip { border-radius: 999px; }
.b[aria-pressed="true"] { background: var(--vb-accent-soft); border-color: var(--vb-accent-border); color: var(--vb-accent-text); }
.inline { border: 0; padding: 4px 2px; background: transparent; font: inherit; text-decoration: underline; cursor: pointer; }
.note { font-size: 14px; }
.note.warn { color: var(--vb-warn); } .note.bad { color: var(--vb-danger); }
.logo { flex: none; color: var(--vb-accent-text); }
.dot { display: inline-block; width: 8px; height: 8px; margin: 0 5px; border-radius: 50%; background: var(--vb-accent-text); animation: beat .7s ease-in-out infinite alternate; }
.dot.still { animation: none; background: var(--vb-muted); }
@keyframes beat { from { opacity: .35; } to { opacity: 1; } }

#p-head { flex: none; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; padding: 8px 16px; min-height: 60px; }
.brand { flex: 1 1 150px; min-width: 0; display: flex; align-items: center; gap: 10px; color: var(--vb-bright); font-size: 16px; font-weight: 600; }
.brand span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.end { flex: 1 1 92px; display: flex; gap: 4px; justify-content: flex-end; }
.steps { display: flex; gap: 4px; padding: 4px; border-radius: 14px; background: var(--vb-surface); }
.steps button { white-space: nowrap; min-height: 44px; padding: 0 16px; border: 0; border-radius: 10px; background: transparent; color: var(--vb-bright); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.steps button:hover { background: var(--vb-hover); }
.steps button[aria-current] { background: var(--vb-accent); color: var(--vb-on-accent); }
.said { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 0 16px 12px; padding: 4px 4px 4px 16px; border: 1px solid var(--vb-accent-border); border-radius: 14px; background: var(--vb-accent-soft); color: var(--vb-bright); }
.said > span { flex: 1 1 240px; }

#p-page { position: relative; flex: 1; min-height: 0; overflow: auto; display: flex; }
body[data-screen="build"] #p-page, body:not([data-screen="build"]) #build { display: none; }
.col { width: 100%; max-width: 620px; margin: auto; padding: 32px 20px 64px; display: flex; flex-direction: column; gap: 22px; }
.col.wide { max-width: 760px; }
#idea { width: 100%; resize: none; border: 0; outline: 0; background: transparent; color: var(--vb-bright); font: inherit; font-size: 18px; }
.card:focus-within:has(#idea) { border-color: var(--vb-focus); }
textarea::placeholder, input::placeholder { color: var(--vb-muted); opacity: 1; }
.recent { width: 100%; min-height: 44px; display: flex; flex-wrap: wrap; gap: 2px 12px; align-items: baseline; padding: 8px 12px; border: 0; border-radius: 10px; background: transparent; font: inherit; text-align: left; cursor: pointer; }
.recent span { color: var(--vb-muted); font-size: 13px; overflow-wrap: anywhere; }
.kept { display: flex; gap: 12px; padding: 14px 16px; border-radius: 14px; background: var(--vb-accent-soft); color: var(--vb-bright); overflow-wrap: anywhere; }
.kept svg { flex: none; margin-top: 2px; color: var(--vb-accent-text); }
.ai { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 14px 18px; }
.ai + .ai { border-top: 1px solid var(--vb-border); }
.ai .grow { display: flex; flex-direction: column; } .ai .full { flex: 1 0 100%; }
.check { display: flex; gap: 12px; align-items: flex-start; cursor: pointer; } .check > span { display: flex; flex-direction: column; } .check input { flex: none; width: 20px; height: 20px; margin: 2px 0 0; accent-color: var(--vb-accent); }
.field { display: flex; flex-direction: column; gap: 8px; }
.field label { color: var(--vb-bright); font-weight: 500; }
.field input, .field select { min-height: 48px; padding: 0 14px; border: 1px solid var(--vb-border-strong); border-radius: 12px; background: var(--vb-field); color: var(--vb-bright); font: inherit; font-size: 16px; }

#build { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 0 16px 16px; }
.talk { flex: 1 1 320px; max-width: 420px; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
#p-chat { position: relative; flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 18px; outline: 0; }
.you { align-self: flex-end; max-width: 90%; padding: 10px 14px; border-radius: 14px 14px 4px 14px; background: var(--vb-accent-soft); color: var(--vb-bright); white-space: pre-wrap; overflow-wrap: anywhere; }
.you.wait { opacity: .8; }
.ai-says { overflow-wrap: anywhere; } .ai-says.system { color: var(--vb-muted); }
.ai-says pre { overflow-x: auto; padding: 10px; border-radius: 10px; background: var(--vb-code); font-size: 13px; }
.ai-says ul, .ai-says ol { margin: 6px 0; padding-left: 20px; list-style: revert; }
.files { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding: 14px; border: 1px solid var(--vb-accent-border); border-radius: 14px; background: var(--vb-accent-soft); }
.ai-says .files ul { padding: 0; margin: 0; list-style: none; font-size: 14px; }
.work { display: flex; flex-direction: column; gap: 4px; color: var(--vb-muted); } .work div { display: flex; gap: 10px; align-items: center; } .work .now { color: var(--vb-bright); } .work svg { flex: none; width: 18px; color: var(--vb-accent-text); }
#p-auto { flex: none; padding: 0 12px 8px; } #p-auto:empty { display: none; } #p-auto .b { width: 100%; justify-content: flex-start; border-color: transparent; background: transparent; } #p-auto .b:hover { background: var(--vb-hover); }
#p-target { flex: none; padding: 0 12px; } #p-target:empty { display: none; }
.target { display: flex; flex-direction: column; gap: 8px; margin-bottom: 8px; padding: 6px 6px 10px 14px; border: 1px solid var(--vb-accent-border); border-radius: 14px; background: var(--vb-accent-soft); color: var(--vb-bright); font-size: 14px; }
.target > .row { flex-wrap: nowrap; } .target > .row + .row { flex-wrap: wrap; }
.about { display: flex; gap: 8px; align-items: center; min-width: 0; overflow-wrap: anywhere; } .about svg { flex: none; color: var(--vb-accent-text); } .about span { min-width: 0; } .you .about { margin-bottom: 6px; color: var(--vb-muted); font-size: 13px; }
#pick-hint { color: var(--vb-accent-text); }
#composer { flex: none; display: flex; gap: 6px; align-items: flex-end; margin: 0 12px 12px; padding: 5px 5px 5px 14px; border: 1px solid var(--vb-border-strong); border-radius: 14px; background: var(--vb-field); }
#composer:focus-within { border-color: var(--vb-focus); }
#msg { flex: 1; min-width: 0; min-height: 44px; padding: 11px 0; resize: none; border: 0; outline: 0; background: transparent; color: var(--vb-bright); font: inherit; }
.see { flex: 3 1 460px; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 12px; }
#p-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
#p-bar:not(:has(button)) { display: none; }
#p-stage:empty { display: none; }
#p-stage { flex: 1; min-height: 0; display: flex; }
.stage { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; text-align: center; overflow: auto; }
.stage p { max-width: 56ch; overflow-wrap: anywhere; }
#frame-box { flex: 1; min-height: 0; display: flex; justify-content: center; }
#site { width: 100%; height: 100%; border: 1px solid var(--vb-border-strong); border-radius: 14px; background: Canvas; color-scheme: light; }
.phone #site { width: 375px; max-width: 100%; }
.code { flex: 1; min-width: 0; display: flex; overflow: hidden; }
.code nav { flex: 0 1 220px; min-width: 120px; overflow: auto; padding: 10px; border-right: 1px solid var(--vb-border); }
.file { display: block; width: 100%; min-height: 36px; padding: 6px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--vb-muted); font: inherit; font-size: 14px; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.file[aria-current] { background: var(--vb-accent-soft); color: var(--vb-accent-text); }
.code > .grow { display: flex; flex-direction: column; } .code .head { padding: 4px 8px 4px 18px; min-height: 52px; }
.code pre { flex: 1; min-height: 0; margin: 0; padding: 18px; overflow: auto; background: var(--vb-code); color: var(--vb-text); font: 400 14px/1.6 var(--vscode-editor-font-family, ui-monospace, monospace); }

.two { width: 100%; max-width: 1200px; margin: 0 auto; padding: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 24px; align-content: start; }
.marks { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.mark { display: flex; gap: 10px; padding: 5px 0; overflow-wrap: anywhere; } .sign { flex: none; width: 18px; padding-top: 2px; }
.mark.ok .sign { color: var(--vb-ok); } .mark.warn .sign { color: var(--vb-warn); } .mark.bad .sign { color: var(--vb-danger); }

.marks li.none .sign { color: var(--vb-muted); text-align: center; font-size: 13px; }
ol { margin: 0; padding: 0; list-style: none; } ol.numbered { padding-left: 22px; list-style: decimal; display: flex; flex-direction: column; gap: 4px; }
ul.plain { padding-left: 18px; list-style: disc; } .small { gap: 6px; font-size: 14px; } .stack p, .stack li, figure { overflow-wrap: anywhere; }
.tests { display: flex; flex-direction: column; margin: 0 -8px; }
.test { width: 100%; min-height: 44px; align-items: center; padding: 8px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: var(--vb-bright); font: inherit; text-align: left; cursor: pointer; }
.test:hover { background: var(--vb-hover); } .test[aria-expanded="true"] { background: var(--vb-accent-soft); border-color: var(--vb-accent-border); }
.test .grow { flex: 1 1 0; } .test .muted { flex: none; max-width: 40%; } .test .sign { padding: 0; }
figure { margin: 0; display: flex; flex-direction: column; gap: 6px; } .shot { max-width: 100%; max-height: 420px; align-self: flex-start; border: 1px solid var(--vb-border-strong); border-radius: 10px; }
.step { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 14px; align-items: end; } .step legend { padding: 0 8px; color: var(--vb-bright); font-weight: 600; } .step > .row { grid-column: 1 / -1; }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 14px; }

#p-tools { position: fixed; z-index: 5; top: 60px; right: 12px; width: 380px; max-width: calc(100% - 24px); max-height: calc(100vh - 76px); overflow: auto; display: flex; flex-direction: column; gap: 16px; padding: 18px; border: 1px solid var(--vb-border-strong); border-radius: 18px; background: var(--vb-surface); box-shadow: 0 18px 50px var(--vb-shadow); }
#p-tools section { display: flex; flex-direction: column; gap: 4px; }
@media (max-width: 900px) {
  #build { flex-direction: column; overflow: auto; }
  .talk { flex: 0 0 auto; max-width: none; } #p-chat { max-height: 42vh; }
  .see { flex: 1 0 460px; }
  .code { flex-wrap: wrap; }
}`;
