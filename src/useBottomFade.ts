import {useEffect,type RefObject} from "react";
import {attachScrollFade} from "./scrollFade.js";
const scrollRegions=[
 ".page",".todoContent",".todoBatchRows",".journalEditor textarea",
 ".translationContent",".translationContent textarea",".codexSessionList",
 ".shelfScroll",".shelfCards",".noteEditor",".pomoConfig",".messagePluginList",
 ".phoneTransferContent",".phonePluginFeedback",".mailReader",
 ".settingsNav",".settingsContent",".pluginInstalledScroll",
 ".pluginInstallFeedback .pluginInstallDescription",".pluginInstallFeedback .pluginCardText",
 ".pluginInstallFeedback .pluginHealth"
].join(",");
export function useBottomFade(panel:RefObject<HTMLElement|null>,active:boolean,page:string) {
 useEffect(()=>{
  const root=panel.current;
  if(!active||!root)return;
  return attachScrollFade(root,scrollRegions);
 },[panel,active,page]);
}
