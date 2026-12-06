import { useState } from "react";

type TierId = "free_stack" | "hybrid_hook" | "full_i2v";

export function CostBlueprintView() {
  const [tier, setTier] = useState<TierId>("hybrid_hook");
  const [monthlyVideos, setMonthlyVideos] = useState(120);
  const [pricePerPack, setPricePerPack] = useState(49);
  const [videosPerPack, setVideosPerPack] = useState(15);

  const tierSpecs: Record<
    TierId,
    {
      label: string;
      audience: string;
      cogsPerVideo: number;
      infraMonthly: number;
      summary: string;
      stack: Array<{ layer: string; tool: string; unitCost: string }>;
    }
  > = {
    free_stack: {
      label: "$0 Free-API Stack",
      audience: "Day-1 validation & pre-revenue pilots",
      cogsPerVideo: 0.0,
      infraMonthly: 0,
      summary:
        "Gemini Flash free tier + local subject isolation + Pexels stock B-roll + Kokoro/browser voice + deterministic 2.5D canvas/FFmpeg assembly.",
      stack: [
        {
          layer: "Storyboard & QA",
          tool: "Gemini 4 Hydrogen (Free Tier)",
          unitCost: "$0.00 / video",
        },
        {
          layer: "Cutout & Motion",
          tool: "Edge cutout + 2.5D Canvas / FFmpeg zoompan",
          unitCost: "$0.00 / video",
        },
        {
          layer: "Voiceover & Sync",
          tool: "Kokoro-82M / Gemini TTS + Whisper.cpp",
          unitCost: "$0.00 / video",
        },
        {
          layer: "Queue & Hosting",
          tool: "pg-boss (Supabase Free) + Cloudflare R2 (10GB Free)",
          unitCost: "$0 / mo",
        },
      ],
    },
    hybrid_hook: {
      label: "Recommended Hybrid ($0.28 / video)",
      audience: "Early paying brands ($49/mo plans)",
      cogsPerVideo: 0.28,
      infraMonthly: 25,
      summary:
        "Funds a single 5s Runway Gen-4 Turbo AI hook clip per ad from customer revenue while keeping Scenes 2–4 deterministic so product labels never warp.",
      stack: [
        {
          layer: "Storyboard & QA",
          tool: "Gemini 4 Hydrogen + Vision Gate",
          unitCost: "$0.01 / video",
        },
        {
          layer: "Hero Hook (5s)",
          tool: "Runway gen4_turbo I2V ($0.05/sec)",
          unitCost: "$0.25 / video",
        },
        {
          layer: "Scenes 2–4 & VO",
          tool: "Deterministic Product PNG + Gemini TTS",
          unitCost: "$0.02 / video",
        },
        {
          layer: "Queue & Worker",
          tool: "BullMQ + Railway Redis ($5) + Fly.io FFmpeg ($20)",
          unitCost: "$25 / mo",
        },
      ],
    },
    full_i2v: {
      label: "Full Multi-Scene AI ($1.23 / video)",
      audience: "Scale tier ($99–$199/mo creative teams)",
      cogsPerVideo: 1.23,
      infraMonthly: 65,
      summary:
        "Parallelizes 3× 5s I2V clips across Runway/Kling with Flux Kontext staged keyframes, 1.4× retry buffer, and ElevenLabs Turbo narration.",
      stack: [
        {
          layer: "Keyframe Staging",
          tool: "BiRefNet + Flux Kontext (3 keyframes)",
          unitCost: "$0.12 / video",
        },
        {
          layer: "3× AI Clips (15s)",
          tool: "Runway gen4_turbo + Kling 3.0 (incl. 1.4× retry)",
          unitCost: "$1.05 / video",
        },
        {
          layer: "Audio & QA",
          tool: "ElevenLabs Turbo + Deepgram + Gemini Vision",
          unitCost: "$0.06 / video",
        },
        {
          layer: "Queue & Storage",
          tool: "BullMQ DAG + Supabase Pro + Cloudflare R2",
          unitCost: "$65 / mo",
        },
      ],
    },
  };

  const active = tierSpecs[tier];
  const packsSold = monthlyVideos / Math.max(1, videosPerPack);
  const grossRevenue = packsSold * pricePerPack;
  const apiSpend = monthlyVideos * active.cogsPerVideo;
  const totalCost = apiSpend + active.infraMonthly;
  const netMarginDollar = grossRevenue - totalCost;
  const grossMarginPct =
    grossRevenue > 0 ? Math.round((netMarginDollar / grossRevenue) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Pipeline Cost &amp; Architecture Simulator
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Compare unit economics across the $0 validation stack, the recommended
          revenue-funded Runway Hook hybrid, and full multi-scene diffusion.
        </p>
      </div>

      {/* Tier Selector */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(Object.keys(tierSpecs) as TierId[]).map((key) => {
          const item = tierSpecs[key];
          const selected = key === tier;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTier(key)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                selected
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-900 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="text-sm font-semibold">{item.label}</div>
              <div
                className={`text-xs mt-1 ${selected ? "text-slate-300" : "text-slate-500"}`}
              >
                {item.audience}
              </div>
              <div
                className={`text-xs mt-3 font-mono tabular-nums ${selected ? "text-blue-300" : "text-blue-600"}`}
              >
                COGS: ${item.cogsPerVideo.toFixed(2)}/video · Infra: $
                {item.infraMonthly}/mo
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Volume & Pricing Controls + Margin Readout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 border border-slate-200 bg-white rounded-xl p-5 space-y-5">
          <h2 className="text-base font-semibold text-slate-900">
            Unit Economics Inputs
          </h2>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-medium text-slate-700">
              <span>Monthly Videos Generated</span>
              <span className="font-mono tabular-nums">{monthlyVideos}</span>
            </div>
            <input
              type="range"
              min={15}
              max={600}
              step={15}
              value={monthlyVideos}
              onChange={(e) => setMonthlyVideos(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-medium text-slate-700">
              <span>Pack Price (USD)</span>
              <span className="font-mono tabular-nums">${pricePerPack}</span>
            </div>
            <input
              type="range"
              min={19}
              max={199}
              step={10}
              value={pricePerPack}
              onChange={(e) => setPricePerPack(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-medium text-slate-700">
              <span>Videos Included per Pack</span>
              <span className="font-mono tabular-nums">{videosPerPack}</span>
            </div>
            <input
              type="range"
              min={5}
              max={40}
              step={5}
              value={videosPerPack}
              onChange={(e) => setVideosPerPack(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">Gross Revenue</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                ${grossRevenue.toFixed(0)}/mo
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">API + Infra Spend</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                ${totalCost.toFixed(0)}/mo
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Net Profit</div>
              <div
                className={`text-lg font-semibold font-mono tabular-nums ${
                  netMarginDollar >= 0 ? "text-emerald-700" : "text-red-700"
                }`}
              >
                ${netMarginDollar.toFixed(0)}/mo
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Gross Margin</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                {grossMarginPct}%
              </div>
            </div>
          </div>
        </div>

        {/* Stack Table */}
        <div className="lg:col-span-7 border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              {active.label} — Component Breakdown
            </h2>
            <p className="text-sm text-slate-600 mt-1">{active.summary}</p>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-5">Pipeline Stage</th>
                <th className="py-2.5 px-5">Implementation</th>
                <th className="py-2.5 px-5 text-right">Estimated Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {active.stack.map((row) => (
                <tr key={row.layer}>
                  <td className="py-3 px-5 font-medium text-slate-900">
                    {row.layer}
                  </td>
                  <td className="py-3 px-5 text-slate-600">{row.tool}</td>
                  <td className="py-3 px-5 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                    {row.unitCost}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
