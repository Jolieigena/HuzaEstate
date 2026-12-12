"use client";

import ImageDropArea from "@/components/shared/ImageDropArea";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import Select from "@/components/shared/Select";
import { DESIGN_CATEGORY_LABELS, DesignsApi, type DesignCategory } from "@/lib/designs/api";
import { CurrencySelect, SpaceSelect } from "@/components/designs/fields";
import { useCurrencyOptions } from "@/lib/currencies";
import { SERVICE_PRICE_TYPE_LABELS, fetchMyProfessionalProfile, formatServicePrice, saveMyProfessionalProfile, uploadProfessionalImage, type PortfolioItemInput, type ServiceOfferingInput, type ServicePriceType } from "@/lib/professional/api";
import { MAX_VIDEO_BYTES, videoContentType } from "@/lib/media/upload";
import { notifyProfilePhotoChanged } from "@/lib/profilePhoto";
import { useToast } from "@/lib/toast-context";
import MultiSelectCombobox from "@/components/shared/MultiSelectCombobox";
import { MAX_SPECIALISATIONS, SPECIALISATION_GROUPS } from "@/lib/professional/specialisations";
import { PageFrame, PrimaryButton, SecondaryButton, fieldClass } from "./ui";

// Saving here calls PUT /professionals/me (access-service), which also sets account.professionalProfileCompleted and
// makes the profile visible on the public /professionals directory. Portfolio management used to be its
// own page (PortfolioPage.tsx, at /professional/portfolio) — merged in here since it's saved as part of
// this same profile document anyway (PUT /professionals/me always saves a complete profile, no partial
// update), so keeping it a separate page just meant two fetches and two saves of the same data.
const PROFESSIONAL_KIND_LABEL: Record<string, string> = { individual: "Individual professional", firm: "Firm / company" };
const MAX_PROJECT_IMAGES = 8;

/** The project being added to a service. With `toDesigns` it is also published as a design. */
interface NewProject {
  title: string;
  description: string;
  year: string;
  images: string[];
  videoUrl: string;
  toDesigns: boolean;
  category: DesignCategory;
  spaceType: string;
  priceType: "fixed" | "on_request";
  price: string;
  currency: string;
  /** What the quote includes, one item per line. */
  included: string;
}
const EMPTY_PROJECT: NewProject = { title: "", description: "", year: "", images: [], videoUrl: "", toDesigns: false, category: "interior", spaceType: "", priceType: "on_request", price: "", currency: "", included: "" };

/** One titled block of the profile form: a numbered heading and a one-line purpose, then the fields. */
function Section({ id, step, title, description, children }: { id: string; step?: number; title?: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white shadow-sm">
      {title && (
        <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">{step}</span>
          <div>
            <h3 className="text-base font-black text-slate-900">{title}</h3>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
        </header>
      )}
      <div className="px-5 py-5 sm:px-6">{children}</div>
    </section>
  );
}

function Field({ label, hint, className = "", children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block text-sm font-bold text-slate-700 ${className}`}>
      {label}
      <div className="mt-1.5">{children}</div>
      {hint && <p className="mt-1 text-xs font-medium text-slate-400">{hint}</p>}
    </label>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-sm font-bold text-slate-700">
      {label}
      <p className={`${fieldClass} mt-1.5 flex items-center bg-slate-50 font-normal text-slate-500`}>{value}</p>
      <p className="mt-1 text-xs font-medium text-slate-400">Set by your administrator.</p>
    </div>
  );
}

function ChecklistGroup({ title, items }: { title: string; items: { label: string; done: boolean; href: string }[] }) {
  return (
    <div className="mt-4">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{title}</p>
      <ul className="mt-2 space-y-1.5">
        {items.map((item) => (
          <li key={item.label}>
            <a href={item.href} className="flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${item.done ? "bg-[#2ec440] text-white" : "border border-slate-300 text-transparent"}`} aria-hidden="true">✓</span>
              <span className={item.done ? "text-slate-400 line-through" : ""}>{item.label}</span>
              <span className="sr-only">{item.done ? "done" : "to do"}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function projectImages(item: PortfolioItemInput): string[] {
  return item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : [];
}

export default function ProfessionalProfileForm() {
  const { account, token, refreshAccount } = useAuth();
  const { showToast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Shown beside each required field once a save was tried.
  const [triedToSave, setTriedToSave] = useState(false);
  const [kind, setKind] = useState<string | undefined>(undefined);
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(undefined);
  const [coverUploading, setCoverUploading] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [displayName, setDisplayName] = useState(account?.name ?? "");
  const [bio, setBio] = useState("");
  const [specialisations, setSpecialisations] = useState<string[]>([]);
  const [yearsExperience, setYearsExperience] = useState("");
  const [city, setCity] = useState("");
  // Country is admin-assigned (set at account creation, used to scope which org-admin can see
  // this account) and deliberately not part of what this form saves — see access-service's
  // upsertMyProfile. Shown read-only below, same treatment as `kind`.
  const [country, setCountry] = useState("");
  const [district, setDistrict] = useState("");
  const [phone, setPhone] = useState("");
  const [portfolio, setPortfolio] = useState<PortfolioItemInput[]>([]);
  const [services, setServices] = useState<ServiceOfferingInput[]>([]);

  const [newService, setNewService] = useState<{ name: string; description: string; priceType: ServicePriceType | ""; price: string; currency: string }>({ name: "", description: "", priceType: "", price: "", currency: "" });
  const { defaultCurrency } = useCurrencyOptions();
  // How many designs this professional has published, shown in the Designs step (null until known).
  // Which service the "add a project" form is open under (null when closed).
  const [openProject, setOpenProject] = useState<number | null>(null);
  const [designCount, setDesignCount] = useState<number | null>(null);
  const [newProject, setNewProject] = useState<NewProject>(EMPTY_PROJECT);
  const [projectImagesUploading, setProjectImagesUploading] = useState(false);
  const [projectVideoUploading, setProjectVideoUploading] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchMyProfessionalProfile(token).then((profile) => {
      if (cancelled || !profile) return;
      setKind(profile.kind);
      setPhotoUrl(profile.photoUrl);
      setCoverUrl(profile.coverUrl);
      // A professional who hasn't completed their profile yet has none of these saved, so the
      // API can hand back undefined — every text field here must stay a string.
      setDisplayName((current) => profile.displayName ?? current);
      setBio(profile.bio ?? "");
      setSpecialisations(profile.specialisations ?? (profile.specialisation ? [profile.specialisation] : []));
      setYearsExperience(profile.yearsExperience != null ? String(profile.yearsExperience) : "");
      setCity(profile.city ?? "");
      setCountry(profile.country ?? "");
      setDistrict(profile.district ?? "");
      setPhone(profile.phone ?? "");
      setPortfolio(profile.portfolio ?? []);
      setServices(profile.services ?? []);
    }).finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [token]);

  // The Designs step shows how many designs exist. Designs need a saved profile, so ask only once it is.
  const profileSaved = account?.professionalProfileCompleted !== false;
  useEffect(() => {
    if (!token || !profileSaved) return;
    let cancelled = false;
    DesignsApi.mine(token).then((result) => {
      if (!cancelled && result.ok) setDesignCount(result.data.designs.length);
    });
    return () => { cancelled = true; };
  }, [token, profileSaved]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    void uploadPhotoFile(file);
  };

  const uploadPhotoFile = async (file?: File) => {
    if (!file || !token) return;
    setPhotoUploading(true);
    setError("");
    try {
      const url = await uploadProfessionalImage(file, file.type, token);
      setPhotoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo.");
    } finally {
      setPhotoUploading(false);
    }
  };

  const uploadCoverFile = async (file?: File) => {
    if (!file || !token) return;
    setCoverUploading(true);
    setError("");
    try {
      setCoverUrl(await uploadProfessionalImage(file, file.type, token));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the cover picture.");
    } finally {
      setCoverUploading(false);
    }
  };

  const addService = () => {
    if (!newService.name.trim()) return;
    const priced = newService.priceType && newService.priceType !== "on_request";
    if (priced && !(Number(newService.price) > 0)) {
      setError("Enter a price above zero, or choose \"On request\".");
      return;
    }
    setError("");
    const next: ServiceOfferingInput[] = [
      ...services,
      {
        name: newService.name.trim(),
        description: newService.description.trim() || undefined,
        ...(newService.priceType ? { priceType: newService.priceType } : {}),
        ...(priced ? { price: Number(newService.price), currency: newService.currency || defaultCurrency } : {}),
      },
    ];
    setServices(next);
    setNewService({ name: "", description: "", priceType: "", price: "", currency: newService.currency });
    // A profile that is already live saves straight away, so nothing added here is lost by leaving the page.
    if (profileSaved) void persist({ services: next }, "Service added.");
    else showToast("Service added. Save your profile to keep it.");
  };
  const removeService = (index: number) => {
    if ((services[index]?.projects?.length ?? 0) > 0 && !window.confirm("Remove this service and its projects?")) return;
    const next = services.filter((_, i) => i !== index);
    setServices(next);
    if (profileSaved) void persist({ services: next }, "Service removed.");
  };

  const handleProjectImagesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    void addProjectImageFiles(files);
  };

  const addProjectImageFiles = async (files: File[]) => {
    if (!files.length || !token) return;
    const room = MAX_PROJECT_IMAGES - newProject.images.length;
    if (room <= 0) {
      showToast(`You can add at most ${MAX_PROJECT_IMAGES} images per project.`, "error");
      return;
    }
    if (files.length > room) showToast(`Only ${room} more ${room === 1 ? "photo fits" : "photos fit"} (${MAX_PROJECT_IMAGES} per project). The rest were skipped.`, "error");
    setProjectImagesUploading(true);
    setError("");
    try {
      const uploaded = await Promise.all(files.slice(0, room).map((file) => uploadProfessionalImage(file, file.type, token)));
      setNewProject((p) => ({ ...p, images: [...p.images, ...uploaded] }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not upload image.", "error");
    } finally {
      setProjectImagesUploading(false);
    }
  };

  const removeNewProjectImage = (index: number) => setNewProject((p) => ({ ...p, images: p.images.filter((_, i) => i !== index) }));

  const handleProjectVideoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !token) return;
    const videoType = videoContentType(file);
    if (!videoType) {
      showToast("Please choose an MP4, WebM, or MOV video.", "error");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      showToast("That video is too large. Choose one under 150 MB.", "error");
      return;
    }
    setProjectVideoUploading(true);
    setError("");
    try {
      const url = await uploadProfessionalImage(file, videoType, token);
      setNewProject((p) => ({ ...p, videoUrl: url }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not upload video.", "error");
    } finally {
      setProjectVideoUploading(false);
    }
  };

  const emptyProject = EMPTY_PROJECT;
  const addProject = async (serviceIndex: number) => {
    if (!token || saving || !newProject.title.trim()) return;
    let designId: string | undefined;
    if (newProject.toDesigns) {
      // Publish it as a design too. If that fails the project is not added, so nothing is half done.
      const fixed = newProject.priceType === "fixed";
      setSaving(true);
      const result = await DesignsApi.create(token, {
        title: newProject.title.trim(),
        description: newProject.description.trim(),
        category: newProject.category,
        spaceType: newProject.spaceType || undefined,
        images: newProject.images,
        furniture: [],
        parts: [],
        included: fixed ? newProject.included.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 12) : [],
        priceType: newProject.priceType,
        price: fixed ? Number(newProject.price) : undefined,
        currency: newProject.currency || defaultCurrency,
        status: "published",
      });
      setSaving(false);
      if (!result.ok) {
        showToast(result.error, "error");
        return;
      }
      designId = result.data.design.id;
      setDesignCount((count) => (count ?? 0) + 1);
    }
    const project: PortfolioItemInput = {
      title: newProject.title.trim(),
      description: newProject.description.trim() || undefined,
      year: newProject.year ? Number(newProject.year) : undefined,
      images: newProject.images,
      videoUrl: newProject.videoUrl || undefined,
      ...(designId ? { designId } : {}),
    };
    const next = services.map((service, i) => (i === serviceIndex ? { ...service, projects: [...(service.projects ?? []), project] } : service));
    setServices(next);
    setNewProject(emptyProject);
    setOpenProject(null);
    if (profileSaved) void persist({ services: next }, designId ? "Project added and published in Designs." : "Project added.");
    else showToast("Project added. Save your profile to keep it.");
  };
  const removeProject = (serviceIndex: number, projectIndex: number) => {
    const next = services.map((service, i) => (i === serviceIndex ? { ...service, projects: (service.projects ?? []).filter((_, j) => j !== projectIndex) } : service));
    setServices(next);
    if (profileSaved) void persist({ services: next }, "Project removed.");
  };
  // Projects saved before projects belonged to a service: move one into a service, or remove it.
  const moveProject = (portfolioIndex: number, serviceIndex: number) => {
    const item = portfolio[portfolioIndex];
    if (!item) return;
    const nextServices = services.map((service, i) => (i === serviceIndex ? { ...service, projects: [...(service.projects ?? []), item] } : service));
    const nextPortfolio = portfolio.filter((_, i) => i !== portfolioIndex);
    setServices(nextServices);
    setPortfolio(nextPortfolio);
    if (profileSaved) void persist({ services: nextServices, portfolio: nextPortfolio }, "Project moved.");
  };
  const removeOtherProject = (index: number) => {
    const next = portfolio.filter((_, i) => i !== index);
    setPortfolio(next);
    if (profileSaved) void persist({ portfolio: next }, "Project removed.");
  };

  const missing = {
    displayName: displayName.trim() ? "" : "Enter your display name.",
    specialisations: specialisations.length > 0 ? "" : "Choose at least one specialisation.",
    years: Number(yearsExperience) >= 1 ? "" : "Enter your years of experience (1 or more).",
    bio: bio.trim().length >= 50 ? "" : "Write at least 50 characters about yourself and your work.",
    phone: phone.trim() ? "" : "Enter your phone number.",
    city: city.trim() ? "" : "Enter your city.",
  };
  const fieldProblem = (key: keyof typeof missing) =>
    triedToSave && missing[key] ? (
      <span role="alert" data-missing className="mt-1 block text-xs font-semibold text-red-600">
        {missing[key]}
      </span>
    ) : null;

  // Saves the whole profile. `overrides` carries a services or projects list that was just changed, since
  // the state update for it has not landed yet when this runs.
  const persist = async (overrides?: { services?: ServiceOfferingInput[]; portfolio?: PortfolioItemInput[] }, message = "Profile updated.") => {
    if (!token || saving) return;
    setTriedToSave(true);
    const problem = Object.values(missing).filter(Boolean).join(" ");
    if (problem) {
      window.setTimeout(() => document.querySelector("[data-missing]")?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
      setError(problem);
      showToast(problem, "error");
      return;
    }
    setSaving(true);
    setError("");
    const result = await saveMyProfessionalProfile(token, {
      displayName, bio, specialisations, city, phone,
      yearsExperience: yearsExperience ? Number(yearsExperience) : undefined,
      portfolio: overrides?.portfolio ?? portfolio, services: overrides?.services ?? services, photoUrl,
      // An empty text removes the cover; the server leaves it alone only when this field is missing altogether.
      coverUrl: coverUrl ?? "",
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      showToast(result.error, "error");
      return;
    }
    await refreshAccount();
    notifyProfilePhotoChanged();
    showToast(message);
  };
  const handleSave = () => persist();

  if (!loaded) return null;

  // What a client needs before the profile can go public: the same "fill in every field" the old
  // banner asked for, now shown as a live checklist.
  const required = [
    { label: "Display name", done: !!displayName.trim(), href: "#details" },
    { label: "Specialisations", done: specialisations.length > 0, href: "#details" },
    { label: "Years of experience", done: Number(yearsExperience) >= 1, href: "#details" },
    { label: "Biography (50 characters or more)", done: bio.trim().length >= 50, href: "#details" },
    { label: "Phone", done: !!phone.trim(), href: "#contact" },
    { label: "City", done: !!city.trim(), href: "#contact" },
  ];
  const doneCount = required.filter((item) => item.done).length;
  const projectCount = portfolio.length + services.reduce((sum, service) => sum + (service.projects?.length ?? 0), 0);
  const recommended = [
    { label: "Profile photo", done: !!photoUrl, href: "#photo" },
    { label: "At least one service", done: services.length > 0, href: "#services" },
    { label: "At least one project", done: projectCount > 0, href: "#services" },
    { label: "At least one design", done: (designCount ?? 0) > 0, href: "#designs" },
  ];
  const isPublic = account?.professionalProfileCompleted !== false;

  return (
    <PageFrame title="Professional profile">
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-6 pb-20 xl:pb-0">
          {error && <p className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">{error}</p>}

          <Section id="photo">
            <ImageDropArea className="flex flex-wrap items-center gap-5" onFiles={(files) => void uploadPhotoFile(files[0])} disabled={photoUploading}>
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full bg-slate-100 ring-4 ring-slate-50">
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-slate-900 text-3xl font-bold text-white">{(displayName || "?").charAt(0)}</div>
                )}
              </div>
              <div>
                <p className="text-base font-black text-slate-900">{displayName || "Your name"}</p>
                {specialisations.length > 0 && <p className="mt-0.5 text-sm text-slate-500">{specialisations.join(" · ")}</p>}
                {kind &&<p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{PROFESSIONAL_KIND_LABEL[kind] ?? kind}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className={`${photoUploading ? "opacity-50" : ""} inline-block cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:border-[#2ec440] hover:text-[#219b31]`}>
                    {photoUploading ? "Uploading…" : photoUrl ? "Change photo" : "Upload photo"}
                    <input type="file" accept="image/*" className="hidden" disabled={photoUploading} onChange={handlePhotoChange} />
                  </label>
                  {photoUrl && (
                    <button type="button" disabled={photoUploading} onClick={() => setPhotoUrl(undefined)} className="rounded-xl px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
            </ImageDropArea>
          </Section>

          <Section id="cover">
            <ImageDropArea className="flex flex-col gap-3" onFiles={(files) => void uploadCoverFile(files[0])} disabled={coverUploading}>
              <div className="h-28 w-full overflow-hidden rounded-2xl bg-gradient-to-r from-slate-50 to-slate-100 sm:h-36">
                {coverUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className={`${coverUploading ? "opacity-50" : ""} inline-block cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:border-[#2ec440] hover:text-[#219b31]`}>
                  {coverUploading ? "Uploading…" : coverUrl ? "Change cover picture" : "Upload cover picture"}
                  <input type="file" accept="image/*" className="hidden" disabled={coverUploading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void uploadCoverFile(file); }} />
                </label>
                {coverUrl && (
                  <button type="button" disabled={coverUploading} onClick={() => setCoverUrl(undefined)} className="rounded-xl px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">
                    Remove cover picture
                  </button>
                )}
              </div>
            </ImageDropArea>
          </Section>

          <Section id="details" step={1} title="About you">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Display name"><input className={fieldClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />{fieldProblem("displayName")}</Field>
              <Field label="Years of experience"><input type="number" min={1} max={80} className={fieldClass} value={yearsExperience} onChange={(e) => setYearsExperience(e.target.value)} />{fieldProblem("years")}</Field>
              <div className="text-sm font-bold text-slate-700 sm:col-span-2">
                <span id="specialisations-label">Specialisations</span>
                <div className="mt-1.5">
                  <MultiSelectCombobox
                    value={specialisations}
                    onChange={setSpecialisations}
                    groups={SPECIALISATION_GROUPS}
                    max={MAX_SPECIALISATIONS}
                    placeholder="Search and choose what you specialise in…"
                    ariaLabel="Specialisations"
                  />
                </div>
                {fieldProblem("specialisations")}
              </div>
              <Field label="Professional biography" className="sm:col-span-2">
                <textarea className={`${fieldClass} min-h-32`} value={bio} onChange={(e) => setBio(e.target.value)} />
                {fieldProblem("bio")}
              </Field>
            </div>
          </Section>

          <Section id="contact" step={2} title="Contact & location">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone"><input className={fieldClass} value={phone} onChange={(e) => setPhone(e.target.value)} />{fieldProblem("phone")}</Field>
              <Field label="City"><input className={fieldClass} value={city} onChange={(e) => setCity(e.target.value)} />{fieldProblem("city")}</Field>
              <ReadOnlyField label="Country" value={country || "Not set"} />
              {district && <ReadOnlyField label="District" value={district} />}
            </div>
          </Section>

          <Section id="services" step={3} title="Services & projects">
            {services.length > 0 && (
              <ul className="mb-4 space-y-4">
                {services.map((service, index) => (
                  <li key={index} className="overflow-hidden rounded-xl border border-slate-200">
                    <div className="flex items-start justify-between gap-3 bg-slate-50 p-3">
                      <div>
                        <p className="text-sm font-bold text-slate-800">{service.name}</p>
                        {formatServicePrice(service) && <p className="mt-0.5 text-xs font-bold text-[#219b31]">{formatServicePrice(service)}</p>}
                        {service.description && <p className="mt-0.5 text-xs text-slate-500">{service.description}</p>}
                      </div>
                      <button type="button" onClick={() => removeService(index)} className="shrink-0 text-xs font-bold text-red-600 hover:text-red-800">Remove</button>
                    </div>
                    <div className="p-3">
                      {(service.projects ?? []).length > 0 && (
                        <ul className="mb-3 grid gap-3 sm:grid-cols-2">
                          {(service.projects ?? []).map((item, projectIndex) => {
                            const images = projectImages(item);
                            return (
                              <li key={projectIndex} className="overflow-hidden rounded-xl border border-slate-100">
                                {images.length > 0 && (
                                  <div className="flex gap-1 overflow-x-auto">
                                    {images.map((url, i) => (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img key={i} src={url} alt="" className="h-28 w-32 shrink-0 object-cover" />
                                    ))}
                                  </div>
                                )}
                                <div className="p-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="text-sm font-bold text-slate-800">{item.title}</p>
                                    <button type="button" onClick={() => removeProject(index, projectIndex)} className="shrink-0 text-xs font-bold text-red-600 hover:text-red-800">Remove</button>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                                    {item.year && <span>{item.year}</span>}
                                    {images.length > 1 && <span>{images.length} photos</span>}
                                    {item.videoUrl && <span className="font-bold text-[#219b31]">Video included</span>}
                                    {item.designId && <Link href={`/designs/${item.designId}`} className="font-bold text-[#219b31] hover:underline">In Designs</Link>}
                                  </div>
                                  {item.description && <p className="mt-1 text-xs text-slate-500">{item.description}</p>}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {openProject === index ? (
                        <div className="rounded-xl border border-dashed border-slate-200 p-3">
                          <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
                            <label className="text-xs font-bold text-slate-700">Project title<input className={`${fieldClass} mt-1.5`} autoFocus value={newProject.title} onChange={(e) => setNewProject((v) => ({ ...v, title: e.target.value }))} placeholder="e.g. Kigali Heights Tower" /></label>
                            <label className="text-xs font-bold text-slate-700">Year<input type="number" className={`${fieldClass} mt-1.5`} value={newProject.year} onChange={(e) => setNewProject((v) => ({ ...v, year: e.target.value }))} /></label>
                          </div>
                          <label className="mt-3 block text-xs font-bold text-slate-700">Description<textarea className={`${fieldClass} mt-1.5`} rows={3} value={newProject.description} onChange={(e) => setNewProject((v) => ({ ...v, description: e.target.value }))} /></label>
                          {newProject.images.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {newProject.images.map((url, i) => (
                                <div key={i} className="relative h-16 w-16">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={url} alt="" className="h-full w-full rounded-lg object-cover" />
                                  <button type="button" onClick={() => removeNewProjectImage(i)} aria-label="Remove image" className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white shadow">&times;</button>
                                </div>
                              ))}
                            </div>
                          )}
                          <ImageDropArea className="mt-3 flex flex-wrap items-center gap-3" onFiles={(files) => void addProjectImageFiles(files)} disabled={projectImagesUploading || newProject.images.length >= MAX_PROJECT_IMAGES}>
                            <label className={`${projectImagesUploading || newProject.images.length >= MAX_PROJECT_IMAGES ? "pointer-events-none opacity-50" : ""} cursor-pointer rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#2ec440] hover:text-[#219b31]`}>
                              {projectImagesUploading ? "Uploading…" : `Add photos (${newProject.images.length}/${MAX_PROJECT_IMAGES})`}
                              <input type="file" accept="image/*" multiple className="hidden" disabled={projectImagesUploading || newProject.images.length >= MAX_PROJECT_IMAGES} onChange={handleProjectImagesChange} />
                            </label>
                            <label className={`${projectVideoUploading ? "opacity-50" : ""} cursor-pointer rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:border-[#2ec440] hover:text-[#219b31]`}>
                              {projectVideoUploading ? "Uploading…" : newProject.videoUrl ? "Change video" : "Add video"}
                              <input type="file" accept="video/*,.mp4,.m4v,.mov,.webm" className="hidden" disabled={projectVideoUploading} onChange={handleProjectVideoChange} />
                            </label>
                            {newProject.videoUrl && (
                              <button type="button" onClick={() => setNewProject((v) => ({ ...v, videoUrl: "" }))} className="text-xs font-bold text-red-600 hover:text-red-800">Remove video</button>
                            )}
                          </ImageDropArea>

                          {profileSaved && (
                            <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-700">
                              <input type="checkbox" className="h-4 w-4 accent-[#2ec440]" checked={newProject.toDesigns} onChange={(e) => setNewProject((v) => ({ ...v, toDesigns: e.target.checked }))} />
                              Also publish it in Designs
                            </label>
                          )}
                          {newProject.toDesigns && (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                              <label className="text-xs font-bold text-slate-700">
                                Type
                                <Select className={`${fieldClass} mt-1.5`} value={newProject.category} aria-label="Design type" onChange={(e) => setNewProject((v) => ({ ...v, category: e.target.value as DesignCategory, spaceType: "" }))}>
                                  {(Object.keys(DESIGN_CATEGORY_LABELS) as DesignCategory[]).map((c) => (
                                    <option key={c} value={c}>{DESIGN_CATEGORY_LABELS[c]}</option>
                                  ))}
                                </Select>
                              </label>
                              <label className="text-xs font-bold text-slate-700">
                                Space
                                <SpaceSelect className={`${fieldClass} mt-1.5`} category={newProject.category} value={newProject.spaceType} onChange={(spaceType) => setNewProject((v) => ({ ...v, spaceType }))} />
                              </label>
                              <label className="text-xs font-bold text-slate-700">
                                Quote
                                <Select className={`${fieldClass} mt-1.5`} value={newProject.priceType} aria-label="Design quote" onChange={(e) => setNewProject((v) => ({ ...v, priceType: e.target.value as "fixed" | "on_request" }))}>
                                  <option value="on_request">Fee on request</option>
                                  <option value="fixed">Fixed fee</option>
                                </Select>
                              </label>
                              {newProject.priceType === "fixed" && (
                                <label className="block text-xs font-bold text-slate-700">
                                  What&apos;s included (one per line)
                                  <textarea className={`${fieldClass} mt-1.5 min-h-20 font-normal`} rows={3} value={newProject.included} onChange={(e) => setNewProject((v) => ({ ...v, included: e.target.value }))} />
                                </label>
                              )}
                              {newProject.priceType === "fixed" && (
                                <div className="grid grid-cols-[1fr_6.5rem] gap-3">
                                  <label className="text-xs font-bold text-slate-700">Amount<input className={`${fieldClass} mt-1.5`} inputMode="decimal" value={newProject.price} onChange={(e) => setNewProject((v) => ({ ...v, price: e.target.value.replace(/[^\d.]/g, "") }))} /></label>
                                  <label className="text-xs font-bold text-slate-700">Currency<CurrencySelect className={`${fieldClass} mt-1.5`} value={newProject.currency || defaultCurrency} onChange={(currency) => setNewProject((v) => ({ ...v, currency }))} /></label>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="mt-3 flex justify-end gap-2">
                            <SecondaryButton type="button" onClick={() => { setOpenProject(null); setNewProject(emptyProject); }}>Cancel</SecondaryButton>
                            <PrimaryButton
                              type="button"
                              onClick={() => addProject(index)}
                              disabled={saving || projectImagesUploading || projectVideoUploading || !newProject.title.trim() || (newProject.toDesigns && (newProject.images.length === 0 || (newProject.priceType === "fixed" && (!(Number(newProject.price) > 0) || !newProject.included.trim()))))}
                            >
                              Add project
                            </PrimaryButton>
                          </div>
                        </div>
                      ) : (
                        <button type="button" onClick={() => { setNewProject(emptyProject); setOpenProject(index); }} className="text-sm font-bold text-[#219b31] hover:underline">
                          + Add a project to this service
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid gap-3 rounded-xl border border-dashed border-slate-200 p-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">Service name<input className={`${fieldClass} mt-1.5`} value={newService.name} onChange={(e) => setNewService((v) => ({ ...v, name: e.target.value }))} placeholder="e.g. Structural assessment" /></label>
              <label className="text-xs font-bold text-slate-700">Description (optional)<input className={`${fieldClass} mt-1.5`} value={newService.description} onChange={(e) => setNewService((v) => ({ ...v, description: e.target.value }))} /></label>
              <label className="text-xs font-bold text-slate-700">
                Price (optional)
                <Select className={`${fieldClass} mt-1.5`} value={newService.priceType} onChange={(e) => setNewService((v) => ({ ...v, priceType: e.target.value as ServicePriceType | "" }))}>
                  <option value="">No price shown</option>
                  {(Object.keys(SERVICE_PRICE_TYPE_LABELS) as ServicePriceType[]).map((t) => (
                    <option key={t} value={t}>{SERVICE_PRICE_TYPE_LABELS[t]}</option>
                  ))}
                </Select>
              </label>
              {newService.priceType && newService.priceType !== "on_request" ? (
                <div className="grid grid-cols-[1fr_5rem] gap-3">
                  <label className="text-xs font-bold text-slate-700">Amount<input className={`${fieldClass} mt-1.5`} inputMode="decimal" value={newService.price} onChange={(e) => setNewService((v) => ({ ...v, price: e.target.value.replace(/[^\d.]/g, "") }))} /></label>
                  <label className="text-xs font-bold text-slate-700">Currency<CurrencySelect className={`${fieldClass} mt-1.5`} value={newService.currency || defaultCurrency} onChange={(currency) => setNewService((v) => ({ ...v, currency }))} /></label>
                </div>
              ) : (
                <div />
              )}
              <div className="sm:col-span-2">
                <SecondaryButton type="button" onClick={addService} disabled={saving || !newService.name.trim() || (!!newService.priceType && newService.priceType !== "on_request" && !(Number(newService.price) > 0))}>Add service</SecondaryButton>
              </div>
            </div>
            {portfolio.length > 0 && (
              <div className="mt-6">
                <p className="text-sm font-bold text-slate-700">Other projects</p>
                <ul className="mt-2 space-y-2">
                  {portfolio.map((item, index) => (
                    <li key={index} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                      <p className="text-sm font-bold text-slate-800">{item.title}{item.year ? <span className="ml-2 text-xs font-normal text-slate-400">{item.year}</span> : null}</p>
                      <div className="flex items-center gap-3">
                        {services.length > 0 && (
                          <Select className={`${fieldClass} min-w-44`} value="" aria-label={`Move ${item.title} to a service`} onChange={(e) => { if (e.target.value !== "") moveProject(index, Number(e.target.value)); }}>
                            <option value="">Move to a service</option>
                            {services.map((service, serviceIndex) => (
                              <option key={serviceIndex} value={serviceIndex}>{service.name}</option>
                            ))}
                          </Select>
                        )}
                        <button type="button" onClick={() => removeOtherProject(index)} className="shrink-0 text-xs font-bold text-red-600 hover:text-red-800">Remove</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section id="designs" step={4} title="Designs">
            {account?.professionalProfileCompleted === false ? (
              <p className="text-sm font-semibold text-slate-500">Save your profile first. Then you can publish priced interior and exterior designs here.</p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-slate-700">{designCount === null ? "Loading…" : designCount === 0 ? "You have no designs yet." : `${designCount} ${designCount === 1 ? "design" : "designs"}`}</p>
                <Link href="/professional/designs" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#2ec440]">
                  {designCount ? "Manage designs" : "Add a design"}
                </Link>
              </div>
            )}
          </Section>
        </div>

        <aside className="hidden xl:sticky xl:top-24 xl:block">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">Profile checklist</h3>
              <span className="text-sm font-bold text-slate-500">{doneCount}/{required.length}</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={doneCount} aria-label="Required fields completed">
              <div className="h-full rounded-full bg-[#2ec440] transition-all" style={{ width: `${(doneCount / required.length) * 100}%` }} />
            </div>
            <p className={`mt-3 rounded-lg px-3 py-2 text-xs font-semibold ${isPublic ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`}>
              {isPublic ? "Your profile is visible to clients." : "Not visible to clients yet. Complete every required field and save."}
            </p>
            <ChecklistGroup title="Required" items={required} />
            <ChecklistGroup title="Recommended" items={recommended} />
            <PrimaryButton className="mt-5 w-full" disabled={saving} onClick={handleSave}>{saving ? "Saving…" : "Save profile"}</PrimaryButton>
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur xl:hidden">
        <span className="text-xs font-bold text-slate-500">{doneCount}/{required.length} required fields done</span>
        <PrimaryButton disabled={saving} onClick={handleSave}>{saving ? "Saving…" : "Save profile"}</PrimaryButton>
      </div>
    </PageFrame>
  );
}
