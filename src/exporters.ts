import { jsPDF } from 'jspdf';
import { AppState } from './types';
import { stamp, downloadBlob, downloadText } from './animation';
import { Store } from './store';

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.92);
  });
}

// --------------------------------------------------------------------- logo

const LOGO_KEY = 'libretactics:logo';

export function getLogo(): string | null {
  try {
    return localStorage.getItem(LOGO_KEY);
  } catch {
    return null;
  }
}

export function setLogo(dataUrl: string | null): void {
  try {
    if (dataUrl) localStorage.setItem(LOGO_KEY, dataUrl);
    else localStorage.removeItem(LOGO_KEY);
  } catch {
    /* storage unavailable */
  }
}

async function logoImage(): Promise<HTMLImageElement | HTMLCanvasElement | null> {
  const src = getLogo();
  if (!src) return null;
  if (src.startsWith('data:image/svg')) {
    const img = await loadImage(src);
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 256;
    c.height = img.naturalHeight || 256;
    c.getContext('2d')?.drawImage(img, 0, 0);
    return c;
  }
  return loadImage(src);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawLogo(target: HTMLCanvasElement, img: HTMLImageElement | HTMLCanvasElement): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  const iw = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const ih = 'naturalHeight' in img ? img.naturalHeight : img.height;
  if (!iw || !ih) return;
  const h = target.height * 0.09;
  const w = (iw / ih) * h;
  const margin = target.width * 0.02;
  ctx.drawImage(img, target.width - w - margin, target.height - h - margin, w, h);
}

export async function withLogo(canvas: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const img = await logoImage();
  if (!img) return canvas;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(canvas, 0, 0);
  drawLogo(out, img);
  return out;
}

export async function exportJpeg(canvas: HTMLCanvasElement, name: string, useLogo = false): Promise<void> {
  const target = useLogo ? await withLogo(canvas) : canvas;
  const blob = await canvasToBlob(target);
  downloadBlob(blob, `${name || 'libretactics'}-${stamp()}.jpg`);
}

export interface DrillNotes {
  name: string;
  objective: string;
  description: string;
  coachingPoints: string;
  progression: string;
}

export async function exportPdf(
  canvas: HTMLCanvasElement,
  notes: DrillNotes,
  meta: { coach: string; team: string; date: string },
  useLogo = false
): Promise<void> {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);

  pdf.setFillColor(14, 58, 36);
  pdf.rect(0, 0, w, 18, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(16);
  pdf.text('LibreTactics', 10, 11.5);
  pdf.setFontSize(10);
  pdf.text(`${meta.team} \u00b7 ${meta.coach} \u00b7 ${meta.date}`, w - 10, 11.5, { align: 'right' });

  if (useLogo) {
    const img = await logoImage();
    if (img) {
      const iw = 'naturalWidth' in img ? img.naturalWidth : img.width;
      const ih = 'naturalHeight' in img ? img.naturalHeight : img.height;
      if (iw && ih) {
        const lw = 24;
        const lh = Math.min(11, (ih / iw) * lw);
        const fmt = img instanceof HTMLCanvasElement || (getLogo() ?? '').includes('image/png') ? 'PNG' : 'JPEG';
        pdf.addImage(img, fmt, w - lw - 8, 3.5, lw, lh);
      }
    }
  }

  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(14);
  pdf.text(notes.name || 'Untitled', 10, 26);

  const imgW = w - 20;
  const imgH = imgW * (canvas.height / canvas.width);
  const maxImgH = h * 0.55;
  const scale = imgH > maxImgH ? maxImgH / imgH : 1;
  pdf.addImage(dataUrl, 'JPEG', 10, 30, imgW * scale, imgH * scale);

  let y = 30 + imgH * scale + 8;
  const section = (title: string, body: string): void => {
    if (!body.trim()) return;
    if (y > h - 12) {
      pdf.addPage('a4', 'landscape');
      y = 16;
    }
    pdf.setFontSize(11);
    pdf.setTextColor(14, 58, 36);
    pdf.text(title, 10, y);
    y += 5.5;
    pdf.setFontSize(10);
    pdf.setTextColor(30, 30, 30);
    const lines = pdf.splitTextToSize(body, w - 20);
    pdf.text(lines, 10, y);
    y += lines.length * 4.6 + 4;
  };
  section('Objective', notes.objective);
  section('Description', notes.description);
  section('Coaching points', notes.coachingPoints);
  section('Progression', notes.progression);

  pdf.setFontSize(8);
  pdf.setTextColor(120, 120, 120);
  pdf.text('Created with LibreTactics \u2014 free, open-source tactics board', 10, h - 6);

  downloadBlob(pdf.output('blob'), `${(notes.name || 'libretactics').replace(/[^\w\-]+/g, '_')}-${stamp()}.pdf`);
}

export function saveDrillFile(store: Store, name: string): void {
  downloadText(store.serialize(), `${(name || 'drill').replace(/[^\w\-]+/g, '_')}.libretactics.json`);
}

// ------------------------------------------------------------------ library

export interface LibraryEntry {
  id: string;
  name: string;
  savedAt: string;
  json: string;
  thumb?: string;
}

const LIB_KEY = 'libretactics:library';

export function listLibrary(): LibraryEntry[] {
  try {
    return JSON.parse(localStorage.getItem(LIB_KEY) ?? '[]') as LibraryEntry[];
  } catch {
    return [];
  }
}

export function saveToLibrary(name: string, store: Store, thumb?: string): LibraryEntry {
  const entries = listLibrary();
  const entry: LibraryEntry = {
    id: Math.random().toString(36).slice(2),
    name,
    savedAt: new Date().toISOString(),
    json: store.serialize(),
    thumb
  };
  entries.unshift(entry);
  localStorage.setItem(LIB_KEY, JSON.stringify(entries.slice(0, 200)));
  return entry;
}

export function deleteFromLibrary(id: string): void {
  const entries = listLibrary().filter((e) => e.id !== id);
  localStorage.setItem(LIB_KEY, JSON.stringify(entries));
}

// ----------------------------------------------------------------- sessions

export interface SessionBlock extends DrillNotes {
  imageDataUrl: string;
}

export interface SessionPlan {
  title: string;
  coach: string;
  team: string;
  date: string;
  blocks: SessionBlock[];
}

export async function exportSessionPdf(session: SessionPlan): Promise<void> {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();

  // cover
  pdf.setFillColor(14, 58, 36);
  pdf.rect(0, 0, w, h, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(30);
  pdf.text(session.title || 'Training session', w / 2, h / 2 - 10, { align: 'center' });
  pdf.setFontSize(14);
  pdf.text(`${session.team} \u00b7 ${session.coach} \u00b7 ${session.date}`, w / 2, h / 2 + 4, { align: 'center' });
  pdf.setFontSize(10);
  pdf.setTextColor(190, 220, 200);
  pdf.text(`${session.blocks.length} drills \u00b7 LibreTactics`, w / 2, h / 2 + 14, { align: 'center' });

  // drills: 2 per page when a layout allows, else 1
  let first = true;
  for (const block of session.blocks) {
    if (!first) pdf.addPage('a4', 'landscape');
    first = false;
    pdf.setTextColor(0, 0, 0);
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, w, h, 'F');
    pdf.setFillColor(14, 58, 36);
    pdf.rect(0, 0, w, 14, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(12);
    pdf.text(block.name || 'Untitled drill', 8, 9);

    const imgW = w * 0.58;
    const imgH = imgW * 0.72; // placeholder aspect, corrected after image load
    const img = new Image();
    img.src = block.imageDataUrl;
    const ratio = img.width && img.height ? img.height / img.width : 0.66;
    const drawH = Math.min(h * 0.62, imgW * ratio);
    pdf.addImage(block.imageDataUrl, 'JPEG', 8, 18, imgW, drawH);

    let y = 18;
    pdf.setTextColor(20, 20, 20);
    const section = (title: string, body: string): void => {
      if (!body.trim()) return;
      pdf.setFontSize(10);
      pdf.setTextColor(14, 58, 36);
      pdf.text(title, w - (w - imgW - 24), y);
      y += 5;
      pdf.setTextColor(30, 30, 30);
      pdf.setFontSize(9);
      const lines = pdf.splitTextToSize(body, w - imgW - 32);
      pdf.text(lines, w - (w - imgW - 24), y);
      y += lines.length * 4.2 + 3;
    };
    section('Objective', block.objective);
    section('Description', block.description);
    section('Coaching points', block.coachingPoints);
    section('Progression', block.progression);

    pdf.setFontSize(8);
    pdf.setTextColor(140, 140, 140);
    pdf.text('Created with LibreTactics', 8, h - 5);
  }

  downloadBlob(pdf.output('blob'), `session-${stamp()}.pdf`);
}

export function computeAspect(canvas: HTMLCanvasElement): number {
  return canvas.height / canvas.width;
}
