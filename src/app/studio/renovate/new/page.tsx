"use client";

import { Suspense, useEffect, useId, useRef, useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import RequireAuth from "@/components/shared/RequireAuth";
import Dialog from "@/components/Dialog";
import PropertySelector, { type PropertySelectorInitial } from "@/components/renovate/PropertySelector";
import { RenovationProjectService } from "@/lib/renovate/projectService";
import { assessmentFromPrompt, newArea } from "@/lib/renovate/assessmentFromPrompt";
import { analysePhotos, applyPhotoAnalysis } from "@/lib/renovate/photoAnalysis";
import Select from "@/components/shared/Select";
import { RENOVATION_AREA_LABELS, RENOVATION_STYLE_LABELS, RenovationAreaKey, RenovationCreationMode, RenovationProject, RenovationPropertyInfo, RenovationStyle, UploadedFile } from "@/lib/renovate/types";
import type { MyProperty } from "@/lib/myProperties";
import { useToast } from "@/lib/toast-context";

interface ModeOption {
  mode: RenovationCreationMode;
  title: string;
  description: string;
  bestFor: string;
  requires: string;
  outputs: string;
  changeable: string;
  icon: React.ReactNode;
}

const MODE_OPTIONS: ModeOption[] = [
  {
    mode: "ai",
    title: "Renovate with Huza AI",
    description: "Upload photographs or plans, describe what you want to change and let Huza AI create renovation directions.",
    bestFor: "You know roughly what you want changed but would rather describe it than plan every detail yourself.",
    requires: "Photos of the space (optional but helpful), the areas you want to change and a rough budget.",
    outputs: "A structured brief plus an AI redesign of your rooms, shown before and after.",
    changeable: "You can switch to manual planning at any time without losing your work.",
    icon: (
      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
      </svg>
    ),
  },
  {
    mode: "inspiration",
    title: "Start from Inspiration",
    description: "Choose a renovation style or sample project and adapt it to your property.",
    bestFor: "You have a look in mind but aren't sure how to translate it into a plan for your specific property.",
    requires: "A few words about the look you have in mind, and the style closest to it if one fits.",
    outputs: "A pre-filled style and area starting point you can adjust freely during the assessment.",
    changeable: "You can move to Huza AI or manual planning at any time.",
    icon: (
      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
      </svg>
    ),
  },
];

type FlowStep = "mode" | "property";

// The project this tab started and has not gone past the first question on: coming back to this page (Back, or a second click on New project)
// reopens it with its answers, to change them, instead of starting another project.
const DRAFT_KEY = "huza_renovate_first_step";
function readDraftId(): string | null {
  try {
    return sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}
function writeDraftId(id: string | null) {
  try {
    if (id) sessionStorage.setItem(DRAFT_KEY, id);
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Without storage a new project is simply started each time.
  }
}
function initialFrom(project: RenovationProject): PropertySelectorInitial {
  const a = project.assessment;
  return {
    areas: a.areas.map((x) => (x.areaKey === "custom" ? `custom:${x.customLabel ?? ""}` : x.areaKey)),
    style: a.style.primaryStyle ?? "",
    budget: a.budgetTimeline.targetBudget,
    budgetCurrency: a.budgetTimeline.currency,
    inspiration: project.creationMode === "inspiration" ? (a.style.inspirationNote ?? "") : undefined,
    propertyType: project.property.source === "registered" ? (project.property.propertyType ?? "") : "",
  };
}


/** A project name made from what the visitor typed into the designs search: the words, capitalised and
 *  kept short, so they only have to press Create. */
function nameFromBrief(brief: string): string {
  const text = brief.trim().replace(/\s+/g, " ");
  if (!text) return "";
  // Kept short, and cut between words, so the name still fits in the page header.
  const cut = text.length > 32 ? `${text.slice(0, 32).replace(/\s+\S*$/, "").trim()}…` : text;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}

function NewProjectContent() {
  const router = useRouter();
  const { showToast } = useToast();
  // Arriving from a designs search that found nothing: open "Renovate with Huza AI" with the search as the brief.
  const params = useSearchParams();
  const brief = params.get("brief") ?? "";
  const fromSearch = params.get("mode") === "ai";
  const [selected, setSelected] = useState<ModeOption | null>(() => (fromSearch ? (MODE_OPTIONS.find((o) => o.mode === "ai") ?? null) : null));
  const [name, setName] = useState(() => (fromSearch ? nameFromBrief(brief) : ""));
  const [description, setDescription] = useState(() => (fromSearch ? brief.slice(0, 500) : ""));
  const [error, setError] = useState("");
  // Starting from inspiration asks what the look is.
  const [lookError, setLookError] = useState("");
  const [look, setLook] = useState<RenovationStyle | "">("");
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<FlowStep>("mode");
  const [project, setProject] = useState<RenovationProject | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [initial, setInitial] = useState<PropertySelectorInitial | undefined>(undefined);

  const titleId = useId();

  // The property is the first thing a new project asks for: opening this page creates a Huza AI project and shows it straight away.
  // The choice of how to start (Huza AI, manual, inspiration) is only shown when asked for with ?choose=1.
  const choose = params.get("choose") === "1";
  const autoStarted = useRef(false);
  useEffect(() => {
    if (choose || autoStarted.current) return;
    autoStarted.current = true;
    const words = brief.slice(0, 500);
    const draftId = readDraftId();
    const draft = draftId ? RenovationProjectService.getById(draftId) : undefined;
    // Still on the first question (nothing past "what are you renovating" done) and not started from a search: reopen it.
    if (draft && !words.trim() && draft.assessment.completedSteps.every((k) => k === "areas") && !draft.concepts?.length) {
      // Reads this browser's saved draft, which only exists after the page has loaded.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProject(draft);
      setInitial(initialFrom(draft));
      setStep("property");
      return;
    }
    const created = RenovationProjectService.create({ name: nameFromBrief(words) || "My renovation", description: words.trim(), creationMode: "ai" });
    if (words.trim()) RenovationProjectService.saveAssessment(created.id, assessmentFromPrompt(created.assessment, words), "Filled in from the description.");
    RenovationProjectService.beginPropertySetup(created.id);
    writeDraftId(created.id);
    setProject(created);
    setStep("property");
  }, [choose, brief]);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!name.trim()) {
      setError("Give your project a name so you can find it later.");
      return;
    }
    const inspired = selected.mode === "inspiration";
    if (inspired && !description.trim()) {
      setLookError("Describe the look you have in mind.");
      return;
    }
    setCreating(true);
    const created = RenovationProjectService.create({ name, description, creationMode: selected.mode });
    if (selected.mode === "ai" && description.trim()) RenovationProjectService.saveAssessment(created.id, assessmentFromPrompt(created.assessment, description), "Filled in from the description.");
    if (inspired) {
      const assessment = assessmentFromPrompt(created.assessment, description);
      assessment.style.inspirationNote = description.trim();
      if (look) assessment.style.primaryStyle = look;
      RenovationProjectService.saveAssessment(created.id, assessment, "Described the inspiration.");
    }
    RenovationProjectService.beginPropertySetup(created.id);
    const saved = RenovationProjectService.getById(created.id) ?? created;
    setInitial(initialFrom(saved));
    setProject(saved);
    setStep("property");
    setCreating(false);
    showToast("Renovation project created.");
  };

  const goToAssessment = (id: string) => {
    router.push(`/studio/renovate/${id}/assessment`);
  };

  if (analysing) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 text-slate-600" role="status">
        <svg className="h-8 w-8 animate-spin text-[#2ec440]" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
        </svg>
        <p className="text-sm font-semibold">Huza AI is looking at your photos…</p>
      </div>
    );
  }

  if (step === "property" && project) {
    return (
      <div className="min-h-screen bg-white">
        <section className="max-w-5xl mx-auto px-6 sm:px-10 py-12 sm:py-16">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-slate-500 mb-6">
            <Link href="/studio/renovate" className="hover:text-slate-900 font-semibold transition-colors">
              My Renovation Projects
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-slate-900 font-semibold">{project.name}</span>
          </nav>

          <PropertySelector
            key={project.id}
            initial={initial}
            onSelectOwned={(myProperty: MyProperty) => {
              RenovationProjectService.selectOwnedProperty(project.id, myProperty);
              showToast("Property selected.");
              goToAssessment(project.id);
            }}
            onRegister={async (propertyInfo: RenovationPropertyInfo, photos: UploadedFile[], choices: string[], style: RenovationStyle | null, budget: number | null, budgetCurrency: string, inspiration?: string) => {
              RenovationProjectService.registerProperty(project.id, propertyInfo);
              // What the person said they are renovating becomes the brief's areas, so the first step is already answered.
              const existing = RenovationProjectService.getById(project.id);
              if (existing) {
                const assessment = JSON.parse(JSON.stringify(existing.assessment)) as typeof existing.assessment;
                // A choice is an area's key, or "custom:" and what the person typed for something that is not in the list.
                const areaFor = (choice: string) => assessment.areas.find((a) => (choice.startsWith("custom:") ? a.customLabel === choice.slice(7) : a.areaKey === choice));
                // The areas are exactly what was chosen now: one that was taken off when this step was changed goes, the others keep what they hold.
                const chosen = choices.map((choice) => {
                  const kept = areaFor(choice);
                  if (kept) return kept;
                  const area = newArea(choice.startsWith("custom:") ? "custom" : (choice as RenovationAreaKey));
                  if (choice.startsWith("custom:")) area.customLabel = choice.slice(7);
                  return area;
                });
                assessment.areas = chosen;
                if (style) assessment.style.primaryStyle = style;
                if (inspiration !== undefined) assessment.style.inspirationNote = inspiration.trim();
                if (budget) {
                  assessment.budgetTimeline.targetBudget = budget;
                  assessment.budgetTimeline.currency = budgetCurrency;
                }
                if (!assessment.completedSteps.includes("areas")) assessment.completedSteps.push("areas");
                // Each photo points at the area it shows.
                photos = photos.map((p) => ({ ...p, relatedAreaId: p.relatedAreaId ? areaFor(p.relatedAreaId)?.id : undefined }));
                RenovationProjectService.saveAssessment(project.id, assessment, "Chose what to renovate.");
              }
              if (photos.length === 0) {
                showToast("Property saved.");
                goToAssessment(project.id);
                return;
              }
              RenovationProjectService.addUploads(project.id, "photos", photos);
              // Huza AI looks at the photos and fills in what it sees; when it cannot (no model on the server), the brief just starts empty.
              setAnalysing(true);
              const labelOf = (photo: UploadedFile) => {
                const area = RenovationProjectService.getById(project.id)?.assessment.areas.find((a) => a.id === photo.relatedAreaId);
                return area ? (area.customLabel || (area.areaKey === "full_property" ? "Whole house" : RENOVATION_AREA_LABELS[area.areaKey])) : "";
              };
              const analysis = await analysePhotos(photos, photos.map(labelOf));
              const current = RenovationProjectService.getById(project.id);
              if (analysis && current) {
                RenovationProjectService.saveAssessment(project.id, applyPhotoAnalysis(current.assessment, analysis), "Filled in from the photos.");
                showToast(analysis.areas.length ? "Huza AI looked at your photos and suggested what to renovate." : "Huza AI looked at your photos.");
              } else {
                showToast("Property and photos saved.");
              }
              goToAssessment(project.id);
            }}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <section className="max-w-6xl mx-auto px-6 sm:px-10 py-12 sm:py-16">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-slate-500 mb-6">
          <Link href="/studio/renovate" className="hover:text-slate-900 font-semibold transition-colors">
            My Renovation Projects
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-slate-900 font-semibold">New Project</span>
        </nav>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#2ec440]/10 text-[#2ec440] font-semibold text-xs uppercase tracking-wide mb-5">
          HuzaEstate Renovate
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-3">How would you like to start?</h1>
        <p className="text-slate-600 text-lg leading-relaxed mb-10 max-w-2xl">
          Pick a starting point for your renovation project. You can switch to a different mode later without losing your work.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {MODE_OPTIONS.map((option) => (
            <div key={option.mode} className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col shadow-sm hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-[#2ec440] mb-5">{option.icon}</div>
              <h2 className="text-lg font-bold text-slate-900 mb-2">{option.title}</h2>
              <p className="text-slate-600 text-sm leading-relaxed mb-4">{option.description}</p>

              <dl className="space-y-3 text-xs mb-6">
                <div>
                  <dt className="font-bold text-slate-400 uppercase tracking-wide mb-0.5">Best for</dt>
                  <dd className="text-slate-600 leading-relaxed">{option.bestFor}</dd>
                </div>
                <div>
                  <dt className="font-bold text-slate-400 uppercase tracking-wide mb-0.5">Information required</dt>
                  <dd className="text-slate-600 leading-relaxed">{option.requires}</dd>
                </div>
                <div>
                  <dt className="font-bold text-slate-400 uppercase tracking-wide mb-0.5">Expected outputs</dt>
                  <dd className="text-slate-600 leading-relaxed">{option.outputs}</dd>
                </div>
                <div>
                  <dt className="font-bold text-slate-400 uppercase tracking-wide mb-0.5">Can I change later?</dt>
                  <dd className="text-slate-600 leading-relaxed">{option.changeable}</dd>
                </div>
              </dl>

              <button
                type="button"
                onClick={() => {
                  setSelected(option);
                  setName("");
                  setDescription("");
                  setError("");
                  setLook("");
                  setLookError("");
                }}
                className="mt-auto w-full bg-slate-900 hover:bg-[#2ec440] text-white font-bold py-3 rounded-xl transition-colors shadow-sm"
              >
                Select {option.title}
              </button>
            </div>
          ))}
        </div>
      </section>

      <Dialog open={selected !== null} onClose={() => setSelected(null)} labelledBy={titleId} panelClassName="max-w-md">
        {selected && (
          <form onSubmit={handleCreate} className="p-6 sm:p-8">
            <h2 id={titleId} className="text-xl font-black text-slate-900 mb-1">
              {selected.title}
            </h2>
            <p className="text-slate-500 text-sm mb-6">Give your renovation project a name to get started.</p>

            <label htmlFor="project-name" className="block text-sm font-bold text-slate-700 mb-2">
              Project name <span className="text-red-500">*</span>
            </label>
            <input
              id="project-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              placeholder="e.g. Kitchen Refresh"
              autoFocus
              aria-invalid={Boolean(error)}
              className={`w-full px-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors mb-1 ${error ? "border-red-300" : "border-slate-200"}`}
            />
            {error && <p className="text-red-600 text-sm font-semibold mb-3">{error}</p>}

            <label htmlFor="project-description" className="block text-sm font-bold text-slate-700 mb-2 mt-4">
              {selected.mode === "inspiration" ? <>Describe your inspiration <span className="text-red-500">*</span></> : <>What do you want to renovate? <span className="text-slate-400 font-medium">(optional)</span></>}
            </label>
            <textarea
              id="project-description"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setLookError("");
              }}
              aria-invalid={Boolean(lookError)}
              rows={5}
              maxLength={1000}
              placeholder={selected.mode === "inspiration" ? "e.g. The calm look of a hotel lobby: warm wood, stone, soft hidden lighting and a few large plants." : "e.g. Open up the kitchen, add more natural light and keep the wooden floor. Keep the budget modest."}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors resize-none"
            />
            {lookError && <p role="alert" className="mt-1 text-red-600 text-sm font-semibold">{lookError}</p>}
            {selected.mode === "inspiration" && (
              <label className="mt-4 block text-sm font-bold text-slate-700">
                Closest style <span className="text-slate-400 font-medium">(optional)</span>
                <Select className="mt-2 w-full px-4 py-3 rounded-xl border border-slate-200 bg-white font-normal" value={look} onChange={(e) => setLook(e.target.value as RenovationStyle | "")}>
                  <option value="">Not sure</option>
                  {(Object.entries(RENOVATION_STYLE_LABELS) as [RenovationStyle, string][]).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 mt-6">
              <button type="button" onClick={() => setSelected(null)} className="px-5 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 transition-colors">
                Back
              </button>
              <button type="submit" disabled={creating} className="px-5 py-3 rounded-xl font-bold text-white bg-slate-900 hover:bg-[#2ec440] transition-colors shadow-lg disabled:opacity-60">
                {creating ? "Creating…" : "Create Project"}
              </button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}

export default function RenovateStudioNewPage() {
  return (
    <RequireAuth>
      <Suspense fallback={null}>
        <NewProjectContent />
      </Suspense>
    </RequireAuth>
  );
}
