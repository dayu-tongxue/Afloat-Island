import {build} from "vite";
import {readFile,writeFile,mkdir} from "node:fs/promises";
const result=await build({configFile:false,build:{write:false,minify:true,sourcemap:false,
  lib:{entry:"plugin-dev/phone-desktop.tsx",name:"IslandPhone",formats:["iife"]},
  rollupOptions:{output:{inlineDynamicImports:true}}}});
const module=result[0].output.find(item=>item.type==="chunk").code.replaceAll("</script","<\\/script");
const style=(await readFile("src/style.css","utf8")).split(/\r?\n/).filter(line=>/^\.(phone|toolActions)/.test(line)).join("\n");
const base="*{box-sizing:border-box}html,body,#root{height:100%;padding:0;margin:0;color:#f3f4f6;font:13px Segoe UI,sans-serif}button{color:inherit;background:#ffffff16;border:0;border-radius:7px;padding:5px 9px;cursor:pointer;font:inherit}button:disabled{opacity:.45;cursor:default}.phoneTransferPage{height:100%;display:flex;flex-direction:column;gap:4px}.toolbar{display:flex;align-items:center}.toolActions{display:flex;gap:5px;flex-wrap:wrap}.phoneTransferContent{overflow:auto;scrollbar-width:thin;color-scheme:dark}button:focus-visible,input:focus-visible{outline:2px solid #8dddff}";
await mkdir("target/phone-plugin",{recursive:true});
await writeFile("target/phone-plugin/desktop.html",'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>'+base+style+'</style><div id="root"></div><script>'+module+'</script></html>');
