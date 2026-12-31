import OwnershipLegend from './OwnershipLegend'
import {
  BASE_LAYER_INFO,
  OVERLAY_INFO,
  type BaseLayerId,
  type OverlayId,
  type OverlayState,
} from '../lib/layers'

interface LayerPanelProps {
  baseLayer: BaseLayerId
  onBaseLayerChange: (id: BaseLayerId) => void
  overlays: Record<OverlayId, OverlayState>
  onOverlayChange: (id: OverlayId, state: OverlayState) => void
}

export default function LayerPanel({
  baseLayer,
  onBaseLayerChange,
  overlays,
  onOverlayChange,
}: LayerPanelProps) {
  return (
    <div>
      <fieldset className="border-t border-line px-3 py-2.5">
        <legend className="float-left mb-1 w-full font-semibold">Base map</legend>
        {(Object.keys(BASE_LAYER_INFO) as BaseLayerId[]).map((id) => (
          <label key={id} className="clear-both flex cursor-pointer items-center gap-2 py-1">
            <input
              type="radio"
              name="base-map"
              checked={baseLayer === id}
              onChange={() => onBaseLayerChange(id)}
            />
            {BASE_LAYER_INFO[id].label}
          </label>
        ))}
      </fieldset>

      <fieldset className="border-t border-line px-3 py-2.5">
        <legend className="float-left mb-1 w-full font-semibold">Layers</legend>
        {(Object.keys(OVERLAY_INFO) as OverlayId[]).map((id) => {
          const state = overlays[id]
          const { label, description } = OVERLAY_INFO[id]
          return (
            <div key={id} className="clear-both">
              <label className="flex cursor-pointer items-center gap-2 py-1">
                <input
                  type="checkbox"
                  checked={state.enabled}
                  onChange={(e) => onOverlayChange(id, { ...state, enabled: e.target.checked })}
                />
                {label}
              </label>
              {state.enabled && (
                <div className="mb-2 ml-[21px] text-xs text-dim">
                  {description && <p className="mb-1">{description}</p>}
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      aria-label={`${label} opacity`}
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={state.opacity}
                      onChange={(e) =>
                        onOverlayChange(id, { ...state, opacity: parseFloat(e.target.value) })
                      }
                      className="h-4 min-w-0 flex-1"
                    />
                    <span className="w-8 text-right tabular-nums">
                      {Math.round(state.opacity * 100)}%
                    </span>
                  </div>
                  {id === 'ownership' && <OwnershipLegend />}
                </div>
              )}
            </div>
          )
        })}
      </fieldset>
    </div>
  )
}
