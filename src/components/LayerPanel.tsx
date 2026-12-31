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
    <div className="flex flex-col gap-5">
      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Base Map
        </h2>
        <div className="flex gap-2">
          {(Object.keys(BASE_LAYER_INFO) as BaseLayerId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onBaseLayerChange(id)}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm transition-colors ${
                baseLayer === id
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-800/60 text-zinc-300 hover:bg-zinc-700/60'
              }`}
            >
              {BASE_LAYER_INFO[id].label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Overlays
        </h2>
        <div className="flex flex-col gap-3">
          {(Object.keys(OVERLAY_INFO) as OverlayId[]).map((id) => {
            const state = overlays[id]
            return (
              <div
                key={id}
                className="rounded-lg border border-zinc-700 bg-zinc-800/60 p-3"
              >
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="text-sm text-zinc-200">{OVERLAY_INFO[id].label}</span>
                  <input
                    type="checkbox"
                    checked={state.enabled}
                    onChange={(e) =>
                      onOverlayChange(id, { ...state, enabled: e.target.checked })
                    }
                    className="size-4 accent-emerald-500"
                  />
                </label>
                <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                  {OVERLAY_INFO[id].description}
                </p>
                {state.enabled && (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[11px] text-zinc-500">Opacity</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={state.opacity}
                      onChange={(e) =>
                        onOverlayChange(id, {
                          ...state,
                          opacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                )}
                {state.enabled && id === 'ownership' && <OwnershipLegend />}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
