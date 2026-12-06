import { CheckCircle2, Clock, Loader2, RotateCw, Trash2, XCircle } from "lucide-react";
import type { RenderJob } from "../types.ts";

interface JobQueueViewProps {
  jobs: RenderJob[];
  isLoading: boolean;
  onRetryJob: (id: string) => void;
  onDeleteJob: (id: string) => void;
  onLoadJobIntoStudio: (job: RenderJob) => void;
  onCreateNewJob: () => void;
}

export function JobQueueView({
  jobs,
  isLoading,
  onRetryJob,
  onDeleteJob,
  onLoadJobIntoStudio,
  onCreateNewJob,
}: JobQueueViewProps) {
  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Render Job Queue
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Parent-child DAG pipeline tracking storyboard timing, Gemini TTS
            voiceover synthesis, and deterministic compositor staging.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNewJob}
          className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          Queue Current Studio Reel
        </button>
      </div>

      {isLoading && jobs.length === 0 ? (
        <div className="border border-slate-200 bg-white rounded-xl p-6 space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-10 bg-slate-100 rounded animate-pulse"
            />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="border border-slate-200 bg-white rounded-xl p-12 text-center space-y-3">
          <Clock className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            No render jobs queued yet
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Approve a storyboard in Studio and click Queue &amp; Synthesize
            Audio to watch the 4-stage pipeline execute and generate synced WAV
            narration.
          </p>
          <button
            type="button"
            onClick={onCreateNewJob}
            className="mt-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 text-slate-800 hover:bg-slate-50 transition-colors"
          >
            Enqueue Active Storyboard
          </button>
        </div>
      ) : (
        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Job ID</th>
                  <th className="py-2.5 px-4">Product</th>
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4">Pipeline Steps</th>
                  <th className="py-2.5 px-4 text-right">Est. Cost</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {job.id}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      <div>{job.productName}</div>
                      <div className="text-xs text-slate-500 font-normal">
                        {job.voiceName} VO · {job.storyboard.totalDurationSec}s
                        · Attempt #{job.attempts}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {job.aspectRatio}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col gap-1">
                        {job.steps.map((step) => (
                          <div
                            key={step.key}
                            className="flex items-center gap-2 text-xs"
                          >
                            {step.status === "completed" && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            )}
                            {step.status === "running" && (
                              <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                            )}
                            {step.status === "pending" && (
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            {step.status === "failed" && (
                              <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            )}
                            <span className="text-slate-700 font-medium">
                              {step.label}
                            </span>
                            <span className="text-slate-400 truncate max-w-[200px]">
                              {step.detail}
                            </span>
                            {step.durationMs !== null && (
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums ml-auto">
                                {step.durationMs}ms
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      ${job.estimatedCostUsd.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          job.status === "completed"
                            ? "text-emerald-700"
                            : job.status === "failed"
                              ? "text-red-700"
                              : "text-blue-700"
                        }`}
                      >
                        {job.status === "completed" && (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {job.status === "failed" && (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {(job.status === "queued" ||
                          job.status === "processing") && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        {job.status === "completed"
                          ? "Completed"
                          : job.status === "failed"
                            ? "Failed"
                            : "Processing"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadJobIntoStudio(job)}
                          className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                          Open in Studio
                        </button>
                        <button
                          type="button"
                          onClick={() => onRetryJob(job.id)}
                          title="Retry job"
                          aria-label="Retry job"
                          className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteJob(job.id)}
                          title="Delete job"
                          aria-label="Delete job"
                          className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
