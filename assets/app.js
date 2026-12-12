(() => {
  "use strict";

  // Endpoint opcional: recibe POST { cv } y puede responder { summary, experiences, technical, soft }.
  const AI_ENDPOINT_URL = "";
  const CV_KEY = "cvstudio-ats-cv-v1";
  const PORTFOLIO_KEY = "cvstudio-ats-portfolio-v1";
  const GOOGLE_FORM_ACTION_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdeDDiOXvfM7cZFzha01Ye3x0trPETzdurtCcAG6TPeUY_BsQ/formResponse";
  const ENTRY_NOMBRE = "entry.496662406";
  const ENTRY_PUESTO = "entry.1982599445";
  const ENTRY_COMENTARIO = "entry.1186457171";
  const GOOGLE_SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vT06u3JEt1SHAUk0RTFR7TZ4-VK--lHFFWWL4OtyKSmWrSwYoR1zwNNvhPizf10V0cCiK0N5JtW_Snh/pub?gid=682388918&single=true&output=csv";
  const COMMENT_EXAMPLES = [
    { name: "Ejemplo de muestra", role: "Administración", comment: "Ejemplo ficticio: Pude ordenar mi experiencia y preparar una versión más clara de mi CV para postularme.", rating: 5, isExample: true },
    { name: "Ejemplo de muestra", role: "Marketing", comment: "Ejemplo ficticio: Las sugerencias de palabras clave me ayudaron a revisar el perfil para una vacante de marketing.", rating: 4, isExample: true },
    { name: "Ejemplo de muestra", role: "Desarrollo de software", comment: "Ejemplo ficticio: La vista previa y las plantillas hicieron más sencillo revisar y actualizar mi currículum.", rating: 5, isExample: true }
  ];
  const RASTERIZED_PDF_MESSAGE = "Este PDF parece estar rasterizado como imagen o contiene muy poco texto seleccionable. Copia y pega el texto de tu CV en «Pegado rápido / Importar texto» para organizarlo automáticamente.";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escapeHTML = (value) => String(value ?? "").replace(/\\\$/g, "$").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const safeURL = (value) => {
    const text = String(value ?? "").trim();
    if (!text) return "";
    try {
      const url = new URL(text);
      return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  };
  const readStored = (key) => {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      console.error("No se pudo leer el almacenamiento local.", error);
      return null;
    }
  };
  const writeStored = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error("No se pudo guardar en el almacenamiento local.", error);
      const status = $("#save-status");
      if (status) status.textContent = "No se pudo guardar. Exporta un respaldo JSON para conservar tus datos.";
      return false;
    }
  };
  const parseStored = (key) => {
    const raw = readStored(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.error("Los datos guardados no tienen un formato válido.", error);
      return null;
    }
  };

  const emptyCV = () => ({
    name: "", target: "", phone: "", email: "", location: "", linkedin: "", website: "", summary: "",
    technical: "", soft: "", template: "harvard", experience: [], education: [], languages: []
  });
  let cv = emptyCV();
  const normaliseCV = (input) => {
    const base = emptyCV();
    const source = input && typeof input === "object" ? input : {};
    for (const key of ["name", "target", "phone", "email", "location", "linkedin", "website", "summary", "technical", "soft"]) {
      if (typeof source[key] === "string") base[key] = source[key].slice(0, key === "summary" ? 700 : 500);
    }
    base.template = ["harvard", "executive", "tech", "corporate", "academic", "senior"].includes(source.template) ? source.template : "harvard";
    base.experience = Array.isArray(source.experience) ? source.experience.slice(0, 20).map((item) => ({
      company: String(item?.company ?? "").slice(0, 200),
      role: String(item?.role ?? "").slice(0, 200),
      start: String(item?.start ?? "").slice(0, 40),
      end: String(item?.end ?? "").slice(0, 40),
      location: String(item?.location ?? "").slice(0, 150),
      achievements: Array.isArray(item?.achievements) ? item.achievements.slice(0, 20).map((line) => String(line).slice(0, 500)) : []
    })) : [];
    base.education = Array.isArray(source.education) ? source.education.slice(0, 20).map((item) => ({
      institution: String(item?.institution ?? "").slice(0, 200),
      degree: String(item?.degree ?? "").slice(0, 200),
      date: String(item?.date ?? "").slice(0, 100),
      detail: String(item?.detail ?? "").slice(0, 300)
    })) : [];
    base.languages = Array.isArray(source.languages) ? source.languages.slice(0, 20).map((item) => ({
      name: String(item?.name ?? "").slice(0, 100),
      level: String(item?.level ?? "").slice(0, 100)
    })) : [];
    return base;
  };

  function highlightMetrics(value) {
    return escapeHTML(value).replace(/(?:[$€£]\s?\d[\d,.]*(?:\s?(?:%|k|m|mil|millones))?|\b\d[\d,.]*\s?(?:%|x|horas|personas|clientes|proyectos|millones)\b)/gi,
      '<strong class="cv-metric">$&</strong>');
  }

  function normalizeText(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function normalizeWebURL(value) {
    const text = String(value ?? "").trim().replace(/[),.;]+$/, "");
    if (!text) return "";
    return safeURL(/^(?:https?:\/\/|mailto:)/i.test(text) ? text : `https://${text}`);
  }

  async function extractPDFLines(file) {
    if (!window.pdfjsLib) throw new Error("La librería PDF.js no está disponible. Recarga la página y vuelve a intentar.");
    if (file.size > 25 * 1024 * 1024) throw new Error("El archivo PDF supera el límite de 25 MB.");
    const data = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data }).promise;
    const lines = [];
    let characterCount = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const rows = [];
      for (const item of content.items) {
        if (!item.str?.trim() || !item.transform) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        const fontSize = Math.max(Number(item.height) || 0, Math.hypot(item.transform[2], item.transform[3]));
        let row = rows.find((candidate) => Math.abs(candidate.y - y) <= 2.5);
        if (!row) {
          row = { y, items: [], fontSize: 0 };
          rows.push(row);
        }
        row.items.push({ x, text: item.str });
        row.fontSize = Math.max(row.fontSize, fontSize);
      }
      rows.sort((a, b) => b.y - a.y);
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        const text = row.items.map((item) => item.text.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        if (text) {
          lines.push({ text, fontSize: row.fontSize, page: pageNumber });
          characterCount += text.length;
        }
      }
    }
    if (characterCount < 40) throw new Error(RASTERIZED_PDF_MESSAGE);
    return lines;
  }

  function parsePDFResume(lines) {
    const fullText = lines.map((line) => line.text).join("\n");
    const result = emptyCV();
    const plainLines = lines.map((line) => line.text.trim()).filter(Boolean);
    const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    const emails = [...fullText.matchAll(emailPattern)].map((match) => match[0]);
    const phoneText = fullText.replace(/\b(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}\b/g, " ");
    const phone = [...phoneText.matchAll(/(?:\+\s?\d{1,3}[\s().-]*)?(?:\(?\d{2,4}\)?[\s().-]*){2,4}\d{2,4}(?:\s*(?:ext\.?|x)\s*\d{1,6})?/gi)]
      .find((match) => match[0].replace(/\D/g, "").length >= 7);
    const linkedIn = fullText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:in|pub)\/[^\s<>()]+/i);
    const linkText = fullText.replace(emailPattern, " ");
    const urls = [...linkText.matchAll(/(?:https?:\/\/|www\.)[^\s<>()]+|(?:linkedin\.com|github\.com)\/[^\s<>()]+|\b(?:[a-z0-9-]+\.)+(?:github\.io|com|me|net|io)(?:\/[^\s<>()]*)?/gi)]
      .map((match) => normalizeWebURL(match[0]));
    if (emails.length) result.email = emails[0];
    if (phone) result.phone = phone[0].trim();
    if (linkedIn) result.linkedin = normalizeWebURL(linkedIn[0]);
    result.website = urls.find((url) => url && !/linkedin\.com/i.test(url)) || "";
    result.location = plainLines.flatMap((line) => line.split(/[|•]/).map((part) => part.trim()))
      .find((line) => line.length <= 100 && /,\s*(?:m[eé]xico|colombia|espa[nñ]a|argentina)\s*$/i.test(line)) || "";

    const topCandidates = lines.slice(0, 12).filter(({ text }) => {
      const normalized = normalizeText(text);
      return text.length >= 3 && text.length <= 70 && !/@|https?:|www\.|linkedin\.com|github\.com|\d{5,}/i.test(text)
        && !/^(perfil|resumen|experiencia|educacion|formacion|habilidades|idiomas|contacto)\b/.test(normalized);
    });
    const prominent = topCandidates.slice(0, 8).reduce((best, candidate) =>
      !best || candidate.fontSize > best.fontSize ? candidate : best, null);
    if (prominent && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(prominent.text)) result.name = prominent.text;

    const sectionNames = {
      summary: ["perfil", "perfil profesional", "resumen", "resumen profesional", "sobre mi", "acerca de mi", "professional summary"],
      experience: ["experiencia", "experiencia laboral", "experiencia profesional", "historial laboral", "trayectoria profesional", "work experience"],
      education: ["educacion", "formacion", "formacion academica", "educacion y formacion", "educacion y certificaciones", "certificaciones", "certificados", "licencias", "education"],
      technical: ["habilidades", "habilidades tecnicas", "competencias", "competencias tecnicas", "aptitudes", "skills", "technical skills"],
      soft: ["habilidades blandas", "competencias blandas", "soft skills"],
      languages: ["idiomas", "languages"]
    };
    const sections = { summary: [], experience: [], education: [], technical: [], soft: [], languages: [] };
    let activeSection = "";
    for (const text of plainLines) {
      const heading = normalizeText(text).replace(/[:：\s]+$/, "").trim();
      const found = Object.entries(sectionNames).find(([, names]) => names.includes(heading));
      if (found) {
        activeSection = found[0];
        continue;
      }
      if (activeSection) sections[activeSection].push(text);
    }

    const nameIndex = plainLines.indexOf(result.name);
    if (nameIndex >= 0) {
      for (const line of plainLines.slice(nameIndex + 1, nameIndex + 5)) {
        if (line.length < 90 && !/@|https?:|www\.|linkedin\.com|\d{7,}/i.test(line)
          && !/,\s*(?:m[eé]xico|colombia|espa[nñ]a|argentina)\s*$/i.test(line)
          && !Object.values(sectionNames).flat().includes(normalizeText(line).replace(/[:：\s]+$/, "").trim())) {
          result.target = line;
          break;
        }
      }
    }
    result.summary = sections.summary.join(" ").replace(/\s+/g, " ").trim().slice(0, 700);
    result.technical = sections.technical.join(", ").replace(/\s+/g, " ").trim().slice(0, 500);
    result.soft = sections.soft.join(", ").replace(/\s+/g, " ").trim().slice(0, 500);

    const datePattern = /((?:(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)[\s,.-]*)?(?:19|20)\d{2}|actualidad|presente|present)\s*(?:[-–—]|a|hasta)\s*((?:(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)[\s,.-]*)?(?:19|20)\d{2}|actualidad|presente|present)/i;
    const cleanLine = (line) => line.replace(/^[\s•*▪●–—-]+/, "").trim();
    const extractEntries = (sourceLines, kind) => {
      const entries = [];
      let current = kind === "experience"
        ? { company: "", role: "", start: "", end: "", location: "", achievements: [] }
        : { institution: "", degree: "", date: "", detail: "" };
      const hasData = () => kind === "experience"
        ? Boolean(current.company || current.role || current.start || current.end || current.achievements.length)
        : Boolean(current.institution || current.degree || current.date || current.detail);
      const push = () => {
        if (hasData()) entries.push(current);
        current = kind === "experience"
          ? { company: "", role: "", start: "", end: "", location: "", achievements: [] }
          : { institution: "", degree: "", date: "", detail: "" };
      };
      for (const rawLine of sourceLines) {
        const line = cleanLine(rawLine);
        if (!line) continue;
        let dateMatch = line.match(datePattern);
        if (!dateMatch && kind === "education") {
          const yearMatch = line.match(/\b(?:19|20)\d{2}\b/);
          if (yearMatch) dateMatch = [yearMatch[0], yearMatch[0], yearMatch[0]];
        }
        if (kind === "experience" && dateMatch && (current.start || current.end || current.achievements.length)) push();
        if (dateMatch) {
          if (kind === "experience") {
            current.start = dateMatch[1].trim();
            current.end = dateMatch[2].trim();
          } else current.date = dateMatch[0] === dateMatch[1]
            ? dateMatch[0].trim()
            : `${dateMatch[1].trim()} – ${dateMatch[2].trim()}`;
        }
        const remainder = dateMatch ? line.replace(dateMatch[0], "").replace(/^[\s|,;–—-]+|[\s|,;–—-]+$/g, "").trim() : line;
        if (!remainder) continue;
        if (kind === "experience") {
          if (/^[•▪●*-]/.test(rawLine.trim())) {
            current.achievements.push(line);
          } else {
            const parts = remainder.split(/\s+[|]\s+|\s{2,}/).map((part) => part.trim()).filter(Boolean);
            if (parts.length > 1) {
              if (!current.role) {
                current.role = parts[0];
                current.company = parts[1] || "";
              } else if (!current.company) {
                current.company = parts[0];
                current.location = parts[1] || "";
              }
              if (parts[2] && !current.location) current.location = parts[2];
            } else if (!current.role) current.role = remainder;
            else if (!current.company) current.company = remainder;
            else if (!current.location && !current.achievements.length) current.location = remainder;
            else if (current.achievements.length) {
              push();
              current.role = remainder;
            } else current.achievements.push(remainder);
          }
        } else {
          const parts = remainder.split(/\s+[|]\s+/).map((part) => part.trim()).filter(Boolean);
          if (parts.length > 1) {
            if (!current.degree) current.degree = parts[0];
            if (!current.institution) current.institution = parts[1] || "";
            if (parts[2] && !current.detail) current.detail = parts[2];
          } else if (!current.degree) current.degree = remainder;
          else if (!current.institution) current.institution = remainder;
          else if (!current.detail) current.detail = remainder;
          else {
            push();
            current.degree = remainder;
          }
        }
      }
      push();
      return entries.slice(0, 20);
    };
    result.experience = extractEntries(sections.experience, "experience");
    result.education = extractEntries(sections.education, "education");
    result.languages = sections.languages.map((line) => cleanLine(line)).filter(Boolean).slice(0, 20).map((line) => {
      const parts = line.split(/\s*(?:[:|–—-]|\()\s*/);
      return { name: parts[0].replace(/[)]$/, "").trim(), level: parts.slice(1).join(" ").replace(/[)]$/, "").trim() };
    }).filter((item) => item.name);

    if (!result.target && !result.summary && !result.experience.length && !result.education.length
      && !result.technical && !result.soft && !result.languages.length && !result.name
      && !result.email && !result.phone && !result.linkedin && !result.website) {
      throw new Error("Se encontró texto, pero no se identificaron secciones reconocibles (Perfil, Experiencia, Educación, Habilidades o Idiomas).");
    }
    return result;
  }

  function parseSkillList(value) {
    return String(value || "").split(/[,;•·]/).map((skill) => skill.trim()).filter(Boolean);
  }

  function suggestedSkillsForTarget(target) {
    const role = normalizeText(target);
    const catalogs = [
      { match: /venta|sales|comercial|account|ejecutiv/, technical: ["CRM", "prospección comercial", "gestión de cartera"], soft: ["negociación", "orientación al cliente"] },
      { match: /marketing|mercadotec|publicidad|contenido|seo/, technical: ["SEO y SEM", "analítica digital", "gestión de campañas"], soft: ["comunicación estratégica", "creatividad"] },
      { match: /administr|finanz|contab|asistent|operacion/, technical: ["Excel avanzado", "gestión administrativa", "elaboración de reportes"], soft: ["organización", "atención al detalle"] },
      { match: /tecnolog|software|desarroll|program|sistemas|\bit\b|datos/, technical: ["desarrollo de software", "Git", "metodologías ágiles"], soft: ["resolución de problemas", "colaboración"] },
      { match: /salud|medic|enferm|clinic|hospital|farmac/, technical: ["atención clínica", "expedientes clínicos", "protocolos de seguridad"], soft: ["empatía", "trabajo interdisciplinario"] },
      { match: /ingenier|mecanic|civil|industrial|electric|calidad/, technical: ["gestión de proyectos", "control de calidad", "análisis de datos"], soft: ["resolución de problemas", "colaboración"] },
      { match: /atencion|servicio|soporte|call center|customer/, technical: ["gestión de CRM", "soporte al cliente", "resolución de incidencias"], soft: ["escucha activa", "comunicación efectiva"] }
    ];
    return catalogs.find((catalog) => catalog.match.test(role)) || {
      technical: ["análisis de datos", "gestión de proyectos", "herramientas digitales"],
      soft: ["comunicación efectiva", "resolución de problemas"]
    };
  }

  function optimizeCVLocally(source) {
    const optimized = normaliseCV(JSON.parse(JSON.stringify(source)));
    let verbsChanged = 0;
    let metricPrompts = 0;
    let summary = optimized.summary.trim();
    const weakStarts = [
      [/^soy\s+(?:(?:un|una)\s+)?/i, "Profesional con trayectoria como "],
      [/^me considero\s+/i, "Profesional con perfil de "],
      [/^(?:encargad[oa]\s+de|responsable\s+de|a cargo de)\s+/i, "Lideré "],
      [/^apoy[eé]\s+(?:en|a)\s+/i, "Contribuí a "],
      [/^trabaj[eé]\s+en\s+/i, "Desarrollé "],
      [/^hice\s+/i, "Implementé "],
      [/^manejo\s+de\s+/i, "Gestioné "],
      [/^particip[eé]\s+en\s+/i, "Colaboré en "]
    ];
    const replacedSummaryStart = weakStarts.some(([pattern, replacement]) => {
      if (!pattern.test(summary)) return false;
      summary = summary.replace(pattern, replacement);
      return true;
    });
    const allSkills = [...parseSkillList(optimized.technical), ...parseSkillList(optimized.soft)];
    if (summary.length < 120) {
      const target = optimized.target.trim() || "su área profesional";
      const experienceCount = optimized.experience.filter((job) => job.role.trim() || job.company.trim()).length;
      const skillPhrase = allSkills.length
        ? `Con conocimientos en ${allSkills.slice(0, 4).join(", ")}${experienceCount ? ` y experiencia en ${experienceCount} puesto${experienceCount === 1 ? "" : "s"}` : ""}.`
        : "Enfoque en aplicar competencias relevantes para los objetivos del puesto.";
      summary = `Perfil profesional enfocado en ${target}.\n${skillPhrase}\nEnfoque en resultados medibles, mejora continua y contribución a objetivos del equipo.`;
    } else {
      if (!replacedSummaryStart) summary = `Perfil profesional orientado/a a resultados: ${summary}`;
      if (!/resultad|impacto|logro|mejora/i.test(normalizeText(summary))) {
        summary = `${summary.replace(/[.\s]+$/, "")}. Enfoque en resultados medibles y mejora continua.`;
      }
    }
    optimized.summary = summary.slice(0, 700);

    const weakAchievementStarts = [
      [/^(?:encargad[oa]\s+de|responsable\s+de|a cargo de)\s+/i, "Lideré "],
      [/^apoy[eé]\s+(?:en|a)\s+/i, "Contribuí a "],
      [/^trabaj[eé]\s+en\s+/i, "Desarrollé "],
      [/^hice\s+/i, "Implementé "],
      [/^manejo\s+de\s+/i, "Gestioné "],
      [/^particip[eé]\s+en\s+/i, "Coordiné "]
    ];
    for (const experience of optimized.experience) {
      experience.achievements = experience.achievements.map((achievement) => {
        let text = achievement.trim();
        if (!text) return text;
        const bullet = text.match(/^(?:[-*•▪●]\s*)/);
        const prefix = bullet ? bullet[0] : "";
        let body = bullet ? text.slice(prefix.length) : text;
        const replacement = weakAchievementStarts.find(([pattern]) => pattern.test(body));
        if (replacement) {
          body = body.replace(replacement[0], replacement[1]);
          verbsChanged += 1;
        }
        text = `${prefix}${body}`;
        if (!/(?:\d|[%$€£])/.test(text) && !/\[\s*[^]]*(?:x%|x\s*%|m[eé]trica real)[^]]*\]/i.test(text)) {
          text = `${text} [+X%: añade tu cifra real]`;
          metricPrompts += 1;
        }
        return text;
      });
    }

    const catalog = suggestedSkillsForTarget(optimized.target);
    const existing = [...parseSkillList(optimized.technical), ...parseSkillList(optimized.soft)];
    const existingNormalized = new Set(existing.map(normalizeText));
    const addTechnical = catalog.technical.filter((skill) => !existingNormalized.has(normalizeText(skill))).slice(0, 3);
    for (const skill of addTechnical) existingNormalized.add(normalizeText(skill));
    const addSoft = catalog.soft.filter((skill) => !existingNormalized.has(normalizeText(skill))).slice(0, 2);
    optimized.technical = [...parseSkillList(optimized.technical), ...addTechnical].join(", ");
    optimized.soft = [...parseSkillList(optimized.soft), ...addSoft].join(", ");
    return {
      cv: optimized,
      verbsChanged,
      metricPrompts,
      keywordsAdded: [...addTechnical, ...addSoft]
    };
  }

  function applyAIResultToCV(base, result) {
    const optimized = normaliseCV(JSON.parse(JSON.stringify(base)));
    const source = result?.optimization || result?.result || result;
    if (!source || typeof source !== "object" || Array.isArray(source)) return optimized;
    if (typeof source.summary === "string") optimized.summary = source.summary.slice(0, 700);
    if (typeof source.technical === "string") optimized.technical = source.technical.slice(0, 500);
    if (typeof source.soft === "string") optimized.soft = source.soft.slice(0, 500);
    if (Array.isArray(source.experiences)) {
      for (const item of source.experiences) {
        const index = Number(item.index);
        if (Number.isInteger(index) && optimized.experience[index] && Array.isArray(item.achievements)) {
          optimized.experience[index].achievements = item.achievements.slice(0, 20).map((line) => String(line).slice(0, 500));
        }
      }
    } else if (Array.isArray(source.achievements) && optimized.experience[0]) {
      optimized.experience[0].achievements = source.achievements.slice(0, 20).map((line) => String(line).slice(0, 500));
    }
    return optimized;
  }

  async function requestAIOptimization(cvData) {
    if (!AI_ENDPOINT_URL) return null;
    let timeout;
    try {
      const controller = new AbortController();
      timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(AI_ENDPOINT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvData }),
        signal: controller.signal
      });
      if (!response.ok) return null;
      const result = await response.json();
      return result && typeof result === "object" && !Array.isArray(result) ? result : null;
    } catch {
      return null;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  function initCVEditor() {
    const form = $("#cv-form");
    if (!form) return;
    cv = normaliseCV(parseStored(CV_KEY) || emptyCV());
    if (window.pdfjsLib?.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
    const experienceList = $("#experience-list");
    const educationList = $("#education-list");
    const languageList = $("#language-list");
    let pendingOptimization = null;

    function renderRepeaters() {
      experienceList.innerHTML = cv.experience.map((item, index) => `
        <article class="repeat-card" data-repeat="experience" data-index="${index}">
          <div class="mb-2 flex items-center justify-between"><strong class="text-xs text-slate-600">Puesto ${index + 1}</strong><button class="remove-button" type="button" data-remove="experience" data-index="${index}">Eliminar</button></div>
          <div class="form-grid">
            <label>Empresa<input data-field="company" value="${escapeHTML(item.company)}"></label><label>Cargo<input data-field="role" value="${escapeHTML(item.role)}"></label>
            <label>Fecha de inicio<input data-field="start" value="${escapeHTML(item.start)}" placeholder="Ene 2022"></label><label>Fecha de fin<input data-field="end" value="${escapeHTML(item.end)}" placeholder="Actualidad"></label>
            <label class="sm:col-span-2">Ciudad<input data-field="location" value="${escapeHTML(item.location)}"></label>
            <label class="sm:col-span-2">Logros (un logro por línea)<textarea data-field="achievements" rows="3" placeholder="Aumenté las ventas en 20%...">${escapeHTML(item.achievements.join("\n"))}</textarea></label>
          </div>
        </article>`).join("");
      educationList.innerHTML = cv.education.map((item, index) => `
        <article class="repeat-card" data-repeat="education" data-index="${index}">
          <div class="mb-2 flex items-center justify-between"><strong class="text-xs text-slate-600">Registro ${index + 1}</strong><button class="remove-button" type="button" data-remove="education" data-index="${index}">Eliminar</button></div>
          <div class="form-grid"><label>Institución<input data-field="institution" value="${escapeHTML(item.institution)}"></label><label>Título / certificación<input data-field="degree" value="${escapeHTML(item.degree)}"></label><label>Fecha<input data-field="date" value="${escapeHTML(item.date)}" placeholder="2024"></label><label>Detalle (opcional)<input data-field="detail" value="${escapeHTML(item.detail)}"></label></div>
        </article>`).join("");
      languageList.innerHTML = cv.languages.map((item, index) => `
        <div class="repeat-card grid grid-cols-[1fr_1fr_auto] items-end gap-2" data-repeat="language" data-index="${index}">
          <label>Idioma<input data-field="name" value="${escapeHTML(item.name)}" placeholder="Español"></label>
          <label>Nivel<input data-field="level" value="${escapeHTML(item.level)}" placeholder="Nativo / B2"></label>
          <button class="remove-button mb-2" type="button" data-remove="language" data-index="${index}">Eliminar</button>
        </div>`).join("");
    }

    function syncForm() {
      for (const [key, value] of Object.entries(cv)) {
        const field = form.elements.namedItem(key);
        if (field && typeof value === "string") field.value = value;
      }
      $("#template-select").value = cv.template;
      $("#summary-count").textContent = String(cv.summary.length);
      renderRepeaters();
      renderCV();
      scoreCV();
    }

    function readForm() {
      for (const key of ["name", "target", "phone", "email", "location", "linkedin", "website", "summary", "technical", "soft"]) {
        const field = form.elements.namedItem(key);
        if (field) cv[key] = field.value;
      }
      cv.template = $("#template-select").value;
      $("#summary-count").textContent = String(cv.summary.length);
    }

    function confirmImportOverwrite() {
      const hasExistingData = Boolean(cv.name || cv.target || cv.phone || cv.email || cv.location || cv.linkedin || cv.website
        || cv.summary || cv.technical || cv.soft || cv.experience.length || cv.education.length || cv.languages.length);
      return !hasExistingData || window.confirm("Importar el contenido reemplazará los campos actuales del currículum. ¿Deseas continuar?");
    }

    function applyImportedCV(imported) {
      imported.template = cv.template;
      cv = normaliseCV(imported);
      syncForm();
      writeStored(CV_KEY, cv);
    }

    function showPDFImportStatus(message, kind = "success") {
      const status = $("#pdf-import-status");
      const styles = {
        success: "mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800",
        error: "mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800",
        info: "mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800"
      };
      status.className = styles[kind];
      status.textContent = message;
    }

    function buildMasterPrompt(data) {
      return `Actúa como especialista en selección de personal y currículums compatibles con ATS. Mejora el resumen profesional y los logros para el puesto "${data.target || "indicado en el CV"}". Usa verbos de acción, conserva todos los hechos y no inventes resultados, métricas, herramientas, empresas ni responsabilidades. Si falta una cifra, agrega [+X%: añade tu cifra real] como marcador editable. Mantén el idioma español. Devuelve únicamente JSON válido: {"summary":"...","experiences":[{"index":0,"achievements":["..."]}],"technical":"...","soft":"..."}. Datos actuales:\n${JSON.stringify({ summary: data.summary, technical: data.technical, soft: data.soft, experiences: data.experience.map(({ company, role, achievements }, index) => ({ index, company, role, achievements })) }, null, 2)}`;
    }

    function countChangedActionVerbs(before, after) {
      const impactVerb = /^(?:lider[eé]|optimiz[eé]|optimic[eé]|implement[eé]|coordin[eé]|increment[eé]|contribu[ií]|desarroll[eé]|gestion[eé]|colabor[eé])\b/i;
      let count = 0;
      after.experience.forEach((job, jobIndex) => {
        job.achievements.forEach((achievement, achievementIndex) => {
          const previous = before.experience[jobIndex]?.achievements[achievementIndex] || "";
          const plain = achievement.replace(/^(?:[-*•▪●]\s*)/, "").trim();
          if (achievement !== previous && impactVerb.test(plain)) count += 1;
        });
      });
      return count;
    }

    function renderOptimizationComparison(before, after) {
      const beforeScore = scoreCV(before, false);
      const afterScore = scoreCV(after, false);
      const beforeSkills = new Set([...parseSkillList(before.technical), ...parseSkillList(before.soft)].map(normalizeText));
      const newKeywords = [...parseSkillList(after.technical), ...parseSkillList(after.soft)]
        .filter((skill) => !beforeSkills.has(normalizeText(skill)));
      const changedVerbs = countChangedActionVerbs(before, after);
      const metricPrompts = after.experience.flatMap((job, index) => job.achievements.filter((line, lineIndex) =>
        /\[\s*[^]]*x%[^]]*\]/i.test(line) && !/\[\s*[^]]*x%[^]]*\]/i.test(before.experience[index]?.achievements[lineIndex] || ""))).length;
      const scoreChange = afterScore - beforeScore;
      const summaryParts = [
        scoreChange > 0 ? `+${scoreChange} puntos en puntuación ATS (${beforeScore}% → ${afterScore}%)` : `Puntuación ATS: ${beforeScore}% → ${afterScore}%`,
        `${changedVerbs} ${changedVerbs === 1 ? "verbo de impacto mejorado" : "verbos de impacto mejorados"}`,
        `${newKeywords.length} ${newKeywords.length === 1 ? "palabra clave agregada" : "palabras clave agregadas"}`,
        `${metricPrompts} ${metricPrompts === 1 ? "marcador de métrica editable" : "marcadores de métricas editables"}`
      ];
      $("#optimization-summary").textContent = summaryParts.join(" · ");

      const column = (label, data, accent) => {
        const achievements = data.experience.flatMap((job) => job.achievements.map((achievement) =>
          `<li class="mt-1">${escapeHTML(achievement)}</li>`));
        const skills = [...parseSkillList(data.technical), ...parseSkillList(data.soft)];
        return `<section class="min-w-0 rounded-xl border ${accent} p-4"><h3 class="font-extrabold text-slate-900">${label}</h3><h4 class="mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Perfil profesional</h4><p class="mt-1 whitespace-pre-line text-sm leading-6 text-slate-700">${escapeHTML(data.summary || "Sin resumen")}</p><h4 class="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Logros</h4><ul class="list-disc pl-5 text-sm leading-6 text-slate-700">${achievements.join("") || "<li>Sin logros</li>"}</ul><h4 class="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Habilidades</h4><p class="mt-1 text-sm leading-6 text-slate-700">${escapeHTML(skills.join(" · ") || "Sin habilidades")}</p></section>`;
      };
      $("#optimization-comparison").innerHTML = `${column("Antes", before, "border-slate-200 bg-white")}${column("Después · propuesta", after, "border-emerald-300 bg-emerald-50/50")}`;
    }

    function renderCV() {
      const preview = $("#cv-preview");
      if (!preview) return;
      preview.className = `cv-sheet template-${cv.template}`;
      const contact = [cv.phone, cv.email, cv.location, cv.linkedin, cv.website]
        .filter(Boolean).map((item) => `<span>${escapeHTML(item)}</span>`).join("");
      const experience = cv.experience.filter((item) => item.company || item.role || item.achievements.length).map((item) => {
        const dates = [item.start, item.end].filter(Boolean).join(" – ");
        const achievements = item.achievements.filter((line) => line.trim()).map((line) => `<li>${highlightMetrics(line)}</li>`).join("");
        return `<div class="cv-entry"><div class="cv-entry-heading"><span>${escapeHTML(item.role)}</span><span>${escapeHTML(dates)}</span></div><div class="cv-entry-sub"><span>${escapeHTML(item.company)}</span><span>${escapeHTML(item.location)}</span></div>${achievements ? `<ul>${achievements}</ul>` : ""}</div>`;
      }).join("");
      const education = cv.education.filter((item) => item.institution || item.degree || item.detail).map((item) => `
        <div class="cv-entry"><div class="cv-entry-heading"><span>${escapeHTML(item.degree)}</span><span>${escapeHTML(item.date)}</span></div><div class="cv-entry-sub"><span>${escapeHTML(item.institution)}</span><span>${escapeHTML(item.detail)}</span></div></div>`).join("");
      const skill = (value) => value.split(/[,;•·]/).map((part) => part.trim()).filter(Boolean)
        .map((part) => `<span class="cv-skill">${escapeHTML(part)}</span>`).join('<span class="skill-separator"> • </span>');
      const languages = cv.languages.filter((item) => item.name || item.level)
        .map((item) => `<span class="cv-language">${escapeHTML(item.name)}${item.level ? ` (${escapeHTML(item.level)})` : ""}</span>`)
        .join('<span class="skill-separator"> • </span>');
      const experienceSection = experience ? `<section class="cv-section"><h2>Experiencia profesional</h2>${experience}</section>` : "";
      const educationSection = education ? `<section class="cv-section"><h2>Educación y certificaciones</h2>${education}</section>` : "";
      const summarySection = cv.summary ? `<section class="cv-section"><h2>Perfil profesional</h2><p>${escapeHTML(cv.summary)}</p></section>` : "";
      const technicalSection = cv.technical ? `<section class="cv-section"><h2>Habilidades técnicas</h2><p class="cv-skills">${skill(cv.technical)}</p></section>` : "";
      const softSection = cv.soft ? `<section class="cv-section"><h2>Habilidades blandas</h2><p class="cv-skills">${skill(cv.soft)}</p></section>` : "";
      const languageSection = languages ? `<section class="cv-section"><h2>Idiomas</h2><p class="cv-skills">${languages}</p></section>` : "";
      const sections = cv.template === "academic"
        ? `${summarySection}${educationSection}${experienceSection}${technicalSection}${softSection}${languageSection}`
        : `${summarySection}${experienceSection}${educationSection}${technicalSection}${softSection}${languageSection}`;
      preview.innerHTML = `
        <header class="cv-header"><h1 class="cv-name">${escapeHTML(cv.name || "Tu nombre completo")}</h1>${cv.target ? `<p class="cv-target">${escapeHTML(cv.target)}</p>` : ""}<div class="cv-contact">${contact || "<span>Teléfono · Correo · Ciudad</span>"}</div></header>
        ${sections}`;
    }

    function scoreCV(data = cv, updateDisplay = true) {
      const scoreTips = $("#score-tips");
      let score = 0;
      const tips = [];
      const add = (points, condition, message) => {
        if (condition) score += points;
        else tips.push(message);
      };
      add(10, Boolean(data.name.trim()), "Añade tu nombre completo");
      add(10, Boolean(data.email.trim() && data.phone.trim()), "Completa correo y teléfono");
      add(5, Boolean(data.location.trim()), "Añade ciudad y país");
      add(5, Boolean(data.target.trim()), "Especifica el puesto objetivo");
      add(15, data.summary.trim().length >= 300 && data.summary.trim().length <= 450, "Lleva el resumen a 300–450 caracteres");
      add(10, data.summary.trim().length > 0, "Incluye un resumen profesional");
      const achievements = data.experience.flatMap((item) => item.achievements).filter((line) => line.trim());
      const numeric = achievements.filter((line) => /(?:\d|%|\$|€|£)/.test(line) && !/\[\s*[^]]*x\s*%[^]]*\]/i.test(line)).length;
      add(15, achievements.length >= 2 && numeric >= 1, "Añade al menos 2 logros e incluye métricas (%, $, números)");
      add(10, achievements.length >= 3, "Incluye 3 o más logros con verbos de acción");
      const allContent = `${data.target} ${data.summary} ${data.technical} ${data.soft}`.toLowerCase();
      const keywords = ["gestión", "análisis", "desarrollo", "liderazgo", "ventas", "proyecto", "datos", "cliente", "estrategia", "diseño", "comunicación", "automatización"];
      const found = keywords.filter((keyword) => allContent.includes(keyword)).length;
      add(10, found >= 3, "Incluye palabras clave relevantes para la vacante");
      add(5, data.experience.some((item) => item.company && item.role), "Completa empresa y cargo en experiencia");
      add(5, data.education.some((item) => item.institution && item.degree), "Completa tu educación o certificaciones");
      add(5, Boolean(data.technical.trim()), "Añade habilidades técnicas específicas");
      score = Math.min(100, score);
      if (updateDisplay) {
        $("#score-value").textContent = `${score}%`;
        $("#score-bar").style.width = `${score}%`;
        $("#score-bar").className = `h-full rounded-full transition-all ${score >= 75 ? "bg-emerald-500" : score >= 45 ? "bg-amber-500" : "bg-blue-600"}`;
        scoreTips.innerHTML = (tips.length ? tips.slice(0, 5).map((tip) => `<li>• ${escapeHTML(tip)}</li>`) : ["¡Buen trabajo! Revisa cada vacante y adapta las palabras clave."].map((tip) => `<li>✓ ${escapeHTML(tip)}</li>`)).join("");
      }
      return score;
    }

    form.addEventListener("input", () => {
      readForm();
      renderCV();
      scoreCV();
      writeStored(CV_KEY, cv);
      const status = $("#save-status");
      if (status) status.textContent = "Cambios guardados en este navegador.";
    });
    document.addEventListener("input", (event) => {
      const field = event.target.closest("[data-repeat][data-field]");
      if (!field || !form.contains(field)) return;
      const card = field.closest("[data-repeat]");
      const type = card.dataset.repeat;
      const index = Number(card.dataset.index);
      if (!Number.isInteger(index) || !cv[type]?.[index]) return;
      cv[type][index][field.dataset.field] = field.dataset.field === "achievements"
        ? field.value.split(/\r?\n/).slice(0, 20)
        : field.value;
      renderCV();
      scoreCV();
      writeStored(CV_KEY, cv);
    });
    document.addEventListener("click", (event) => {
      const add = event.target.closest("[data-add]");
      const remove = event.target.closest("[data-remove]");
      if (add && form.contains(add.closest("form")) || add && add.closest("#form-panel")) {
        const type = add.dataset.add;
        const empty = { experience: { company: "", role: "", start: "", end: "", location: "", achievements: [] }, education: { institution: "", degree: "", date: "", detail: "" }, language: { name: "", level: "" } }[type];
        const collection = type === "language" ? "languages" : type;
        if (empty && cv[collection].length < 20) cv[collection].push(empty);
        renderRepeaters();
        writeStored(CV_KEY, cv);
      }
      if (remove && remove.closest("#form-panel")) {
        const type = remove.dataset.remove;
        const collection = type === "language" ? "languages" : type;
        cv[collection].splice(Number(remove.dataset.index), 1);
        renderRepeaters();
        renderCV();
        scoreCV();
        writeStored(CV_KEY, cv);
      }
    });

    $("#sample-button").addEventListener("click", () => {
      cv = normaliseCV({
        name: "Ana García López", target: "Gerente de marketing digital", phone: "+52 55 1234 5678", email: "ana.garcia@email.com",
        location: "Ciudad de México, México", linkedin: "linkedin.com/in/anagarcia", website: "anagarcia.com",
        summary: "Profesional de marketing digital con más de 7 años de experiencia liderando estrategias de adquisición, contenido y analítica para empresas B2B y B2C. Especialista en optimización de campañas multicanal y gestión de equipos. He impulsado el crecimiento sostenible mediante decisiones basadas en datos, mejora continua y colaboración transversal.",
        experience: [
          { company: "Nube Creativa", role: "Gerente de marketing digital", start: "Ene 2021", end: "Actualidad", location: "Ciudad de México", achievements: ["Incrementé los leads calificados en 38% mediante la optimización de campañas de búsqueda y contenido.", "Reduje el costo por adquisición en $24,000 al trimestre con pruebas A/B y segmentación basada en datos.", "Lideré un equipo de 6 especialistas y coordiné 4 lanzamientos de producto."] },
          { company: "Mercado Uno", role: "Especialista de marketing", start: "Mar 2018", end: "Dic 2020", location: "Ciudad de México", achievements: ["Aumenté la tasa de conversión de 2.1% a 3.4% mediante mejoras al recorrido de compra.", "Automaticé reportes semanales y reduje 8 horas de trabajo manual al mes."] }
        ],
        education: [{ institution: "Universidad Nacional Autónoma de México", degree: "Licenciatura en Mercadotecnia", date: "2017", detail: "" }],
        technical: "Google Analytics, Google Ads, SEO, HubSpot, Excel, pruebas A/B", soft: "Liderazgo, comunicación, pensamiento analítico",
        languages: [{ name: "Español", level: "Nativo" }, { name: "Inglés", level: "Avanzado C1" }]
      });
      syncForm();
      writeStored(CV_KEY, cv);
    });

    $("#clear-button").addEventListener("click", () => {
      if (!window.confirm("¿Limpiar todos los datos del currículum guardados en este navegador? Esta acción no se puede deshacer.")) return;
      cv = emptyCV();
      syncForm();
      try { localStorage.removeItem(CV_KEY); } catch (error) { console.error("No se pudo borrar el almacenamiento local.", error); }
    });
    $("#export-json-button").addEventListener("click", () => downloadBlob(JSON.stringify(cv, null, 2), "cvstudio-respaldo.json", "application/json"));
    $("#import-button").addEventListener("click", () => $("#import-file").click());
    $("#import-file").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2 * 1024 * 1024) throw new Error("El archivo supera el límite de 2 MB.");
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("El respaldo debe ser un objeto JSON de CVStudio.");
        cv = normaliseCV(parsed);
        syncForm();
        writeStored(CV_KEY, cv);
      } catch (error) {
        window.alert(`No se pudo importar el respaldo: ${error.message}`);
      } finally {
        event.target.value = "";
      }
    });
    $("#pdf-import-button").addEventListener("click", () => $("#pdf-import-file").click());
    $("#pdf-import-file").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      showPDFImportStatus("Leyendo el texto del PDF en este dispositivo…", "info");
      try {
        if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
          throw new Error("Selecciona un archivo PDF.");
        }
        const lines = await extractPDFLines(file);
        const imported = parsePDFResume(lines);
        if (!confirmImportOverwrite()) { $("#pdf-import-status").className = "hidden"; return; }
        applyImportedCV(imported);
        showPDFImportStatus("CV importado desde PDF. Revisa los campos y usa 'Optimizar con IA' para mejorar la redacción");
      } catch (error) {
        console.error("No se pudo importar el CV desde PDF.", error);
        showPDFImportStatus(`No se pudo importar el PDF: ${error.message}`, "error");
      } finally {
        event.target.value = "";
      }
    });
    const quickPasteDialog = $("#quick-paste-dialog");
    $("#quick-paste-open-button").addEventListener("click", () => quickPasteDialog.showModal());
    $("#quick-paste-close-button").addEventListener("click", () => quickPasteDialog.close());
    $("#quick-paste-import-button").addEventListener("click", () => {
      const rawText = $("#quick-paste-text").value.trim();
      if (!rawText) {
        showPDFImportStatus("Pega primero el texto de tu currículum.", "error");
        return;
      }
      try {
        const lines = rawText.split(/\r?\n/).map((text) => ({ text: text.trim(), fontSize: 12 })).filter((line) => line.text);
        const imported = parsePDFResume(lines);
        if (!confirmImportOverwrite()) return;
        applyImportedCV(imported);
        showPDFImportStatus("Texto del CV importado. Revisa los campos y corrige cualquier dato detectado de forma incorrecta.");
        quickPasteDialog.close();
      } catch (error) {
        showPDFImportStatus(`No se pudo organizar el texto: ${error.message}`, "error");
      }
    });

    $("#template-select").addEventListener("change", (event) => {
      cv.template = event.target.value;
      renderCV();
      writeStored(CV_KEY, cv);
    });
    const aiDialog = $("#ai-dialog");
    const optimizeButton = $("#ai-optimize-button");
    const originalButtonText = optimizeButton.textContent;
    optimizeButton.addEventListener("click", async () => {
      readForm();
      const before = normaliseCV(JSON.parse(JSON.stringify(cv)));
      const started = Date.now();
      optimizeButton.disabled = true;
      optimizeButton.setAttribute("aria-busy", "true");
      optimizeButton.textContent = "Analizando tu perfil…";
      optimizeButton.classList.add("animate-pulse");
      try {
        const localResult = optimizeCVLocally(before);
        const endpointResult = await requestAIOptimization(before);
        let after = localResult.cv;
        if (endpointResult) {
          after = optimizeCVLocally(applyAIResultToCV(after, endpointResult)).cv;
        }
        const remainingAnimation = Math.max(0, 1200 - (Date.now() - started));
        if (remainingAnimation) await new Promise((resolve) => setTimeout(resolve, remainingAnimation));
        pendingOptimization = { before, after };
        $("#ai-prompt").value = buildMasterPrompt(before);
        renderOptimizationComparison(before, after);
        aiDialog.showModal();
      } finally {
        optimizeButton.disabled = false;
        optimizeButton.removeAttribute("aria-busy");
        optimizeButton.textContent = originalButtonText;
        optimizeButton.classList.remove("animate-pulse");
      }
    });
    $("#ai-close-button").addEventListener("click", () => {
      pendingOptimization = null;
      aiDialog.close();
    });
    $("#discard-optimization-button").addEventListener("click", () => {
      pendingOptimization = null;
      aiDialog.close();
    });
    $("#accept-optimization-button").addEventListener("click", () => {
      if (!pendingOptimization) return;
      cv = pendingOptimization.after;
      pendingOptimization = null;
      syncForm();
      writeStored(CV_KEY, cv);
      aiDialog.close();
    });
    aiDialog.addEventListener("close", () => { pendingOptimization = null; });
    $("#copy-prompt-button").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("#ai-prompt").value);
        $("#copy-prompt-button").textContent = "Prompt copiado";
        setTimeout(() => { $("#copy-prompt-button").textContent = "Copiar Prompt"; }, 1800);
      } catch (error) {
        console.error("No se pudo copiar el prompt.", error);
        $("#ai-prompt").select();
        window.alert("No fue posible copiar automáticamente. Selecciona y copia el prompt manualmente.");
      }
    });
    $("#apply-ai-button").addEventListener("click", () => {
      const raw = $("#ai-response").value.trim();
      if (!raw) { window.alert("Pega primero la respuesta de la IA."); return; }
      if (!pendingOptimization) return;
      try {
        const result = parseAIResponse(raw);
        pendingOptimization.after = optimizeCVLocally(applyAIResultToCV(pendingOptimization.after, result)).cv;
        renderOptimizationComparison(pendingOptimization.before, pendingOptimization.after);
        $("#ai-response").value = "";
      } catch (error) {
        window.alert(`No se reconoció la respuesta. Usa JSON válido o los encabezados estructurados solicitados. ${error.message}`);
      }
    });

    $("#pdf-button").addEventListener("click", async () => {
      const dialog = $("#download-dialog");
      const progress = $("#download-progress");
      const message = $("#download-message");
      dialog.showModal();
      progress.style.width = "0%";
      const started = Date.now();
      const animation = setInterval(() => { progress.style.width = `${Math.min(95, ((Date.now() - started) / 3000) * 100)}%`; }, 80);
      await new Promise((resolve) => setTimeout(resolve, 3000));
      clearInterval(animation);
      try {
        progress.style.width = "100%";
        message.textContent = "Abriendo la impresión del navegador…";
        const printRoot = $("#print-root");
        const printCopy = $("#cv-preview").cloneNode(true);
        printCopy.id = "print-cv-preview";
        printRoot.replaceChildren(printCopy);
        dialog.close();
        window.print();
        setTimeout(() => printRoot.replaceChildren(), 1000);
      } catch (error) {
        console.error("No se pudo abrir la impresión del currículum.", error);
        if (dialog.open) dialog.close();
        showPDFImportStatus("No se pudo abrir el diálogo de impresión. Usa la opción Imprimir de tu navegador.", "error");
      } finally {
        if (dialog.open) dialog.close();
      }
    });

    $("#edit-tab").addEventListener("click", () => setMobileTab("edit"));
    $("#preview-tab").addEventListener("click", () => setMobileTab("preview"));
    function setMobileTab(tab) {
      const editing = tab === "edit";
      $("#form-panel").classList.toggle("mobile-hidden", !editing);
      $("#preview-panel").classList.toggle("mobile-hidden", editing);
      $("#edit-tab").setAttribute("aria-selected", String(editing));
      $("#preview-tab").setAttribute("aria-selected", String(!editing));
      $("#edit-tab").classList.toggle("bg-white", editing);
      $("#preview-tab").classList.toggle("bg-white", !editing);
    }

    syncForm();
    setMobileTab("edit");
    if (!cv.experience.length && !cv.education.length && !cv.languages.length) {
      renderRepeaters();
    }
  }

  function safeFilename(value) {
    return String(value || "documento").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "documento";
  }
  function parseAIResponse(raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("La respuesta JSON debe ser un objeto.");
      }
      return parsed;
    } catch (jsonError) {
      const result = { experiences: [] };
      let section = "";
      let currentExperience = null;
      for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const summary = line.match(/^(?:resumen|summary)\s*:\s*(.*)$/i);
        const experience = line.match(/^(?:puesto|experiencia)\s*(\d+)\s*(?:[-:–]\s*)?(?:logros?)?\s*:?\s*$/i);
        if (summary) {
          section = "summary";
          result.summary = summary[1];
          currentExperience = null;
        } else if (experience) {
          const index = Number(experience[1]) - 1;
          if (!Number.isInteger(index) || index < 0) continue;
          currentExperience = result.experiences.find((item) => item.index === index);
          if (!currentExperience) {
            currentExperience = { index, achievements: [] };
            result.experiences.push(currentExperience);
          }
          section = "experience";
        } else if (section === "summary") {
          result.summary = `${result.summary || ""} ${line}`.trim();
        } else if (section === "experience" && currentExperience) {
          currentExperience.achievements.push(line.replace(/^(?:[-*•]|\d+[.)])\s*/, ""));
        }
      }
      if (typeof result.summary === "string" || result.experiences.length) return result;
      throw new Error("No se encontraron los encabezados Resumen: o Puesto 1 - Logros.");
    }
  }
  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function initPortfolio() {
    const preview = $("#portfolio-preview");
    if (!preview) return;
    const fields = {
      name: $("#portfolio-name"), title: $("#portfolio-title"), bio: $("#portfolio-bio"), email: $("#portfolio-email"),
      linkedin: $("#portfolio-linkedin"), github: $("#portfolio-github")
    };
    let portfolio = parseStored(PORTFOLIO_KEY) || { name: "", title: "", bio: "", email: "", linkedin: "", github: "", projects: [] };
    const normalisePortfolio = (data) => ({
      name: String(data.name || "").slice(0, 150), title: String(data.title || "").slice(0, 200),
      bio: String(data.bio || "").slice(0, 3000), email: String(data.email || "").slice(0, 200),
      linkedin: String(data.linkedin || "").slice(0, 500), github: String(data.github || "").slice(0, 500),
      projects: Array.isArray(data.projects) ? data.projects.slice(0, 30).map((project) => ({
        name: String(project?.name || "").slice(0, 200), description: String(project?.description || "").slice(0, 1500),
        link: String(project?.link || "").slice(0, 500), tools: String(project?.tools || "").slice(0, 300)
      })) : []
    });
    portfolio = normalisePortfolio(portfolio);
    const projectsContainer = $("#portfolio-projects");

    function renderProjects() {
      projectsContainer.innerHTML = portfolio.projects.map((project, index) => `
        <article class="repeat-card" data-project="${index}">
          <div class="mb-2 flex items-center justify-between"><strong class="text-xs text-slate-600">Proyecto ${index + 1}</strong><button type="button" class="remove-button" data-project-remove="${index}">Eliminar</button></div>
          <label>Nombre<input data-project-field="name" value="${escapeHTML(project.name)}"></label>
          <label class="mt-2">Descripción<textarea data-project-field="description" rows="3">${escapeHTML(project.description)}</textarea></label>
          <label class="mt-2">Tecnologías / habilidades<input data-project-field="tools" value="${escapeHTML(project.tools)}"></label>
          <label class="mt-2">Enlace al proyecto<input data-project-field="link" type="url" value="${escapeHTML(project.link)}" placeholder="https://..."></label>
        </article>`).join("");
    }
    function renderPortfolio() {
      const projects = portfolio.projects.filter((project) => project.name || project.description).map((project) => {
        const href = safeURL(project.link);
        return `<article class="portfolio-project"><h3>${escapeHTML(project.name || "Proyecto")}</h3><p>${escapeHTML(project.description)}</p>${project.tools ? `<p class="mt-3 text-xs font-semibold text-slate-500">${escapeHTML(project.tools)}</p>` : ""}${href ? `<a class="mt-3 inline-block font-bold text-blue-700" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">Ver proyecto ↗</a>` : ""}</article>`;
      }).join("");
      const links = [];
      if (portfolio.email) links.push(`<a href="mailto:${escapeHTML(portfolio.email)}">Correo</a>`);
      for (const [label, value] of [["LinkedIn", portfolio.linkedin], ["GitHub / sitio web", portfolio.github]]) {
        const href = safeURL(value);
        if (href) links.push(`<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`);
      }
      preview.innerHTML = `<header class="portfolio-hero"><p class="mb-2 text-sm font-bold uppercase tracking-widest text-sky-300">Portafolio</p><h2>${escapeHTML(portfolio.name || "Tu nombre")}</h2><p class="mt-3 text-lg">${escapeHTML(portfolio.title || "Tu especialidad")}</p>${portfolio.bio ? `<p class="mt-5 max-w-2xl leading-7">${escapeHTML(portfolio.bio)}</p>` : ""}<div class="portfolio-links">${links.join("")}</div></header><main class="portfolio-body"><h2 class="mb-4 text-2xl font-extrabold text-slate-900">Proyectos destacados</h2>${projects || `<p class="text-slate-500">Agrega proyectos para mostrar tu trabajo.</p>`}</main><footer class="border-t border-slate-200 px-[7%] py-5 text-xs text-slate-500">Portafolio personal</footer>`;
    }
    function persist() {
      writeStored(PORTFOLIO_KEY, portfolio);
      renderPortfolio();
    }
    for (const [key, input] of Object.entries(fields)) input.value = portfolio[key];
    renderProjects();
    renderPortfolio();
    document.addEventListener("input", (event) => {
      const field = event.target;
      const projectField = field.closest("[data-project]");
      if (projectField && field.matches("[data-project-field]")) {
        const index = Number(projectField.dataset.project);
        if (portfolio.projects[index]) portfolio.projects[index][field.dataset.projectField] = field.value;
        persist();
        return;
      }
      const key = Object.keys(fields).find((name) => fields[name] === field);
      if (key) {
        portfolio[key] = field.value;
        persist();
      }
    });
    $("#portfolio-add-project").addEventListener("click", () => {
      if (portfolio.projects.length >= 30) return;
      portfolio.projects.push({ name: "", description: "", link: "", tools: "" });
      renderProjects();
      persist();
    });
    projectsContainer.addEventListener("click", (event) => {
      const button = event.target.closest("[data-project-remove]");
      if (!button) return;
      portfolio.projects.splice(Number(button.dataset.projectRemove), 1);
      renderProjects();
      persist();
    });
    $("#portfolio-download").addEventListener("click", () => {
      const html = buildPortfolioHTML(portfolio);
      downloadBlob(html, `${safeFilename(portfolio.name || "portafolio")}-portfolio.html`, "text/html;charset=utf-8");
    });
  }

  function buildPortfolioHTML(data) {
    const projects = data.projects.filter((project) => project.name || project.description).map((project) => {
      const href = safeURL(project.link);
      return `<article class="project"><h2>${escapeHTML(project.name || "Proyecto")}</h2><p>${escapeHTML(project.description)}</p>${project.tools ? `<p class="tools">${escapeHTML(project.tools)}</p>` : ""}${href ? `<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">Ver proyecto ↗</a>` : ""}</article>`;
    }).join("\n");
    const links = [];
    if (data.email) links.push(`<a href="mailto:${escapeHTML(data.email)}">Correo</a>`);
    for (const [label, value] of [["LinkedIn", data.linkedin], ["GitHub / sitio web", data.github]]) {
      const href = safeURL(value);
      if (href) links.push(`<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`);
    }
    return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escapeHTML(data.bio.slice(0, 155))}"><title>${escapeHTML(data.name || "Portafolio")} | Portafolio</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#1e293b;font:16px/1.65 Inter,Arial,sans-serif;background:#f8fafc}.hero{padding:64px max(7%,calc((100% - 1040px)/2));background:#0f172a;color:white}.eyebrow{color:#7dd3fc;font-size:13px;font-weight:bold;letter-spacing:.14em;text-transform:uppercase}.hero h1{margin:8px 0;font-size:clamp(36px,7vw,64px);line-height:1.08;letter-spacing:-.04em}.title{color:#cbd5e1;font-size:20px}.bio{max-width:760px;margin-top:24px;color:#e2e8f0}.links{display:flex;flex-wrap:wrap;gap:18px;margin-top:26px}.links a,.project a{color:#38bdf8;font-weight:bold}.content{max-width:1040px;margin:0 auto;padding:42px 24px}.content>h2{font-size:28px}.project{margin:16px 0;padding:24px;border:1px solid #e2e8f0;border-radius:14px;background:white}.project h2{margin:0;font-size:22px}.tools{color:#64748b;font-size:14px;font-weight:bold}footer{padding:20px;text-align:center;color:#64748b;font-size:13px}@media(max-width:600px){.hero{padding:42px 24px}.content{padding:30px 18px}}
</style></head><body><header class="hero"><p class="eyebrow">Portafolio</p><h1>${escapeHTML(data.name || "Tu nombre")}</h1><p class="title">${escapeHTML(data.title || "")}</p>${data.bio ? `<p class="bio">${escapeHTML(data.bio)}</p>` : ""}<nav class="links" aria-label="Contacto y redes">${links.join("")}</nav></header><main class="content"><h2>Proyectos destacados</h2>${projects || "<p>Añade proyectos para presentarlos aquí.</p>"}</main><footer>Portafolio personal${data.name ? ` · ${escapeHTML(data.name)}` : ""}</footer></body></html>`;
  }

  function parseCSV(csv) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < csv.length; index += 1) {
      const character = csv[index];
      if (quoted) {
        if (character === '"' && csv[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          cell += character;
        }
      } else if (character === '"' && cell.length === 0) {
        quoted = true;
      } else if (character === ",") {
        row.push(cell);
        cell = "";
      } else if (character === "\n" || character === "\r") {
        row.push(cell);
        cell = "";
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
        if (character === "\r" && csv[index + 1] === "\n") index += 1;
      } else {
        cell += character;
      }
    }
    if (cell.length || row.length) {
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
    }
    return rows;
  }

  function initCommunityComments() {
    const fallback = $("#community-local-fallback");
    const form = $("#community-comment-form");
    const list = $("#community-comment-list");
    const status = $("#community-comment-status");
    if (!fallback || !form || !list || !status) return;

    function renderReview(review, isExample = false) {
      const card = document.createElement("article");
      card.className = "rounded-xl border border-slate-200 bg-slate-50 p-4";
      const header = document.createElement("div");
      header.className = "flex flex-wrap items-start justify-between gap-2";
      const identity = document.createElement("div");
      const name = document.createElement("h4");
      name.className = "font-bold text-slate-900";
      name.textContent = review.name || "Anónimo";
      identity.append(name);
      if (review.role) {
        const role = document.createElement("p");
        role.className = "mt-0.5 text-xs text-slate-500";
        role.textContent = review.role;
        identity.append(role);
      }
      header.append(identity);
      if (review.rating) {
        const stars = document.createElement("span");
        stars.className = "text-amber-600";
        const rating = Math.min(5, Math.max(1, Number(review.rating) || 5));
        stars.textContent = `${"★".repeat(rating)}${"☆".repeat(5 - rating)}`;
        stars.setAttribute("aria-label", `Calificación ${rating} de 5 estrellas`);
        header.append(stars);
      }
      card.append(header);
      if (isExample) {
        const sampleLabel = document.createElement("span");
        sampleLabel.className = "mt-3 inline-block rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900";
        sampleLabel.textContent = "Ejemplo ilustrativo · no es una reseña real";
        card.append(sampleLabel);
      } else if (review.timestamp) {
        const date = document.createElement("p");
        date.className = "mt-2 text-xs text-slate-500";
        date.textContent = review.timestamp;
        card.append(date);
      }
      const comment = document.createElement("p");
      comment.className = "mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700";
      comment.textContent = review.comment;
      card.append(comment);
      list.append(card);
    }

    list.replaceChildren();
    COMMENT_EXAMPLES.forEach((review) => renderReview(review, true));

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const nameInput = $("#community-name");
      const roleInput = $("#community-role");
      const commentInput = $("#community-comment");
      const name = nameInput.value.trim();
      const comment = commentInput.value.trim();
      if (!name || !comment) {
        status.className = "text-sm font-semibold text-red-700";
        status.textContent = "Escribe tu nombre o apodo y un comentario.";
        return;
      }
      const payload = new FormData();
      payload.append(ENTRY_NOMBRE, name);
      payload.append(ENTRY_PUESTO, roleInput.value.trim());
      payload.append(ENTRY_COMENTARIO, comment);
      try {
        await fetch(GOOGLE_FORM_ACTION_URL, { method: "POST", mode: "no-cors", body: payload });
        form.reset();
        status.className = "text-sm font-semibold text-emerald-700";
        status.textContent = "¡Gracias! Tu comentario fue enviado y aparecerá públicamente en cuanto sea aprobado.";
      } catch (error) {
        console.error("No se pudo enviar el comentario a Google Forms.", error);
        status.className = "text-sm font-semibold text-red-700";
        status.textContent = "No se pudo enviar tu comentario. Revisa tu conexión e inténtalo de nuevo.";
      }
    });

    fetch(GOOGLE_SHEET_CSV_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`La hoja respondió con estado ${response.status}.`);
        return response.text();
      })
      .then((csv) => {
        const rows = parseCSV(csv);
        if (!rows.length) throw new Error("La hoja publicada no contiene filas.");
        const headers = rows[0].map((header) => header.replace(/^\uFEFF/, "").trim().toLocaleLowerCase("es"));
        const columns = {
          timestamp: headers.indexOf("marca temporal"),
          name: headers.indexOf("nombre"),
          role: headers.indexOf("puesto"),
          comment: headers.indexOf("comentario"),
          approved: headers.indexOf("aprobado")
        };
        if (Object.values(columns).some((column) => column < 0)) {
          throw new Error("La hoja debe incluir las columnas Marca temporal, Nombre, Puesto, Comentario y Aprobado.");
        }
        const approvedReviews = rows.slice(1).map((cells) => ({
          timestamp: cells[columns.timestamp]?.trim() || "",
          name: cells[columns.name]?.trim() || "",
          role: cells[columns.role]?.trim() || "",
          comment: cells[columns.comment]?.trim() || "",
          approved: cells[columns.approved]?.trim().toLocaleUpperCase("es") === "SI"
        })).filter((review) => review.approved && review.comment);
        approvedReviews.forEach((review) => renderReview(review));
      })
      .catch((error) => {
        console.error("No se pudieron cargar los comentarios aprobados.", error);
        const loadMessage = document.createElement("p");
        loadMessage.className = "md:col-span-2 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-600";
        loadMessage.textContent = "No se pudieron cargar los comentarios aprobados en este momento. Puedes volver a intentarlo más tarde.";
        list.append(loadMessage);
      });
  }

  function init() {
    initCVEditor();
    initPortfolio();
    initCommunityComments();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
