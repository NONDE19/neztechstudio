import { useState } from "react";
import { Check, Plus, Upload } from "lucide-react";
import type { BrandKit } from "../types.ts";
import { fileToDataUrl } from "../lib/imageUtils.ts";

interface BrandKitsViewProps {
  brandKits: BrandKit[];
  activeBrandKitId: string;
  onSelectBrandKit: (id: string) => void;
  onSaveBrandKit: (kit: BrandKit) => void;
}

export function BrandKitsView({
  brandKits,
  activeBrandKitId,
  onSelectBrandKit,
  onSaveBrandKit,
}: BrandKitsViewProps) {
  const [editing, setEditing] = useState<BrandKit>({
    id: `kit-${Date.now().toString(36)}`,
    name: "",
    primaryColor: "#2563EB",
    surfaceColor: "#F8FAFC",
    textColor: "#0F172A",
    defaultOffer: "20% OFF TODAY",
    defaultCta: "Shop Now",
    logoDataUrl: null,
  });
  const [logoError, setLogoError] = useState<string | null>(null);

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    if (!file.type.startsWith("image/")) {
      setLogoError("Please select a PNG, JPEG, or WebP logo file.");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setEditing((prev) => ({ ...prev, logoDataUrl: dataUrl }));
    } catch {
      setLogoError("Failed to load logo file.");
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing.name.trim()) return;
    const newKit: BrandKit = {
      ...editing,
      id: `kit-${Date.now().toString(36)}`,
      name: editing.name.trim(),
    };
    onSaveBrandKit(newKit);
    onSelectBrandKit(newKit.id);
    setEditing({
      id: `kit-${Date.now().toString(36)}`,
      name: "",
      primaryColor: "#2563EB",
      surfaceColor: "#F8FAFC",
      textColor: "#0F172A",
      defaultOffer: "20% OFF TODAY",
      defaultCta: "Shop Now",
      logoDataUrl: null,
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Brand Kits</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Lock brand colors, offer badges, CTA copy, and transparent logos so
          every rendered reel stays on-brand without manual timeline editing.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Existing Kits */}
        <div className="lg:col-span-7 border border-slate-200 bg-white rounded-xl divide-y divide-slate-200">
          {brandKits.map((kit) => {
            const isActive = kit.id === activeBrandKitId;
            return (
              <div
                key={kit.id}
                className="p-4 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-10 h-10 rounded-lg border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden"
                    style={{ backgroundColor: kit.primaryColor }}
                  >
                    {kit.logoDataUrl ? (
                      <img
                        src={kit.logoDataUrl}
                        alt={`${kit.name} logo`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain p-1 bg-white"
                      />
                    ) : (
                      <span className="text-sm font-bold text-white">
                        {kit.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {kit.name}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2">
                      <span className="font-mono tabular-nums">
                        {kit.primaryColor}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{kit.defaultOffer}</span>
                      <span aria-hidden="true">·</span>
                      <span>CTA: {kit.defaultCta}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectBrandKit(kit.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {isActive && <Check className="w-3.5 h-3.5" />}
                  {isActive ? "Active in Studio" : "Use Kit"}
                </button>
              </div>
            );
          })}
        </div>

        {/* Create New Kit */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-5 border border-slate-200 bg-white rounded-xl p-5 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Create Brand Kit
          </h2>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Brand Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Aura Skincare"
              value={editing.name}
              onChange={(e) =>
                setEditing((prev) => ({ ...prev, name: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Primary Accent Color
              </label>
              <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5">
                <input
                  type="color"
                  value={editing.primaryColor}
                  onChange={(e) =>
                    setEditing((prev) => ({
                      ...prev,
                      primaryColor: e.target.value,
                    }))
                  }
                  className="w-6 h-6 rounded cursor-pointer border-0 p-0"
                />
                <span className="font-mono text-xs text-slate-700 tabular-nums">
                  {editing.primaryColor}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Default CTA Button
              </label>
              <input
                type="text"
                value={editing.defaultCta}
                onChange={(e) =>
                  setEditing((prev) => ({
                    ...prev,
                    defaultCta: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Default Offer Badge
            </label>
            <input
              type="text"
              value={editing.defaultOffer}
              onChange={(e) =>
                setEditing((prev) => ({
                  ...prev,
                  defaultOffer: e.target.value,
                }))
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Brand Logo (Optional PNG)
            </label>
            <label className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-lg border border-dashed border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer transition-colors">
              <Upload className="w-4 h-4" />
              {editing.logoDataUrl ? "Replace Logo PNG" : "Upload Logo PNG"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
              />
            </label>
            {logoError && <p className="text-xs text-red-600">{logoError}</p>}
          </div>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Save &amp; Activate Brand Kit
          </button>
        </form>
      </div>
    </div>
  );
}
