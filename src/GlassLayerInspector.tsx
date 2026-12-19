import { glassLayerAvailability, glassLayerGroups, type GlassLayer } from "./glassLayers";
import type { Settings } from "./settings";

export function GlassLayerInspector({settings, soloLayer, isolate, stop, update}: {
  settings: Settings;
  soloLayer: GlassLayer | null;
  isolate: (id: GlassLayer) => void;
  stop: () => void;
  update: (layers: GlassLayer[]) => void;
}) {
  const availability = glassLayerAvailability(settings);
  const {hiddenGlass} = settings;
  return <div className="glassLayerInspector">
    <div className="settingsRow">
      <div>图层显示<p className="settingsRowHelp">勾选的图层会保留在外观设置中。</p></div>
      <div className="glassLayerActions">
        <button type="button" onClick={() => update([])} disabled={!hiddenGlass.length}>恢复全部图层</button>
        {soloLayer !== null && <button type="button" onClick={stop}>结束单层预览</button>}
      </div>
    </div>
    {glassLayerGroups.map(({label,layers}) =>
      <fieldset key={label}>
        <legend>{label}</legend>
        {layers.map(([id,name]) => {
          const visible = !hiddenGlass.includes(id);
          return <div className="settingsRow" key={id}>
            <label><input type="checkbox" checked={visible} onChange={() =>
              update(visible ? [...hiddenGlass,id] : hiddenGlass.filter(layer => layer !== id))}/> {name}
              {!availability[id] && <small className="settingsRowHelp">当前未生效</small>}
            </label>
            <button type="button" aria-label={"仅看"+name} aria-pressed={soloLayer===id}
              onClick={() => isolate(id)}>仅看此层</button>
          </div>;
        })}
      </fieldset>)}
  </div>;
}
