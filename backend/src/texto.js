// Documento de texto corrido (carta, prova, tradução, resumo), em PDF ou Word, a partir
// de uma marcação simples. A fonte cobre letras gregas e sinais usados em artigos.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");
const INTER = (v) => path.join(ASSETS, "fontes", `Inter_${v}.ttf`);
const LOGO = fs.readFileSync(path.join(ASSETS, "logo-cor.png"));
const AZUL = "#0b55a5";
const SEM_LIGA = { liga: false, calt: false }; // senão "fi" e "fl" se perdem ao copiar o texto do PDF

// "um **forte** e *leve*" -> [{ t, b, i }]
export function trechos(linha) {
  const r = [];
  let fim = 0;
  for (const m of linha.matchAll(/\*\*(.+?)\*\*|(?<![*\w])\*(?=\S)(.+?)(?<=\S)\*(?![*\w])/g)) {
    if (m.index > fim) r.push({ t: linha.slice(fim, m.index) });
    r.push(m[1] ? { t: m[1], b: true } : { t: m[2], i: true });
    fim = m.index + m[0].length;
  }
  if (fim < linha.length) r.push({ t: linha.slice(fim) });
  return r;
}

export function blocos(texto) {
  const r = [];
  for (const bruta of String(texto || "").replace(/\r/g, "").split("\n")) {
    const l = bruta.trim();
    if (!l) r.push({ tipo: "vazio" });
    else if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) r.push({ tipo: "quebra" });
    else if (/^#{1,6}\s/.test(l)) r.push({ tipo: "titulo", nivel: /^#{1,2}\s/.test(l) ? 1 : 2, texto: l.replace(/^#+\s+/, "").replace(/\*\*/g, "") });
    else if (/^[-•]\s/.test(l)) r.push({ tipo: "topico", texto: l.slice(2).trim() });
    else if (/^\|.*\|$/.test(l)) {
      const celulas = l.slice(1, -1).split("|").map((c) => c.trim().replace(/\*\*/g, ""));
      if (celulas.every((c) => /^:?-+:?$/.test(c))) continue;
      const ultimo = r.at(-1);
      if (ultimo?.tipo === "tabela") ultimo.linhas.push(celulas);
      else r.push({ tipo: "tabela", linhas: [celulas] });
    } else r.push({ tipo: "texto", texto: l });
  }
  for (const b of r) {
    if (b.tipo !== "tabela") continue;
    const n = Math.max(...b.linhas.map((l) => l.length));
    b.linhas = b.linhas.map((l) => [...l, ...Array(n - l.length).fill("")]);
  }
  return r;
}

const TROCAS = { "→": "->", "←": "<-", "↑": "aumento de ", "↓": "redução de ", "☐": "[ ]", "☑": "[x]", "✓": "x", "\u202f": " ", "\u2011": "-", "\u00a0": " " };
const limpo = (t) => String(t).replace(/[→←↑↓☐☑✓\u202f\u2011\u00a0]/g, (c) => TROCAS[c]).replace(/\p{Extended_Pictographic}\ufe0f?/gu, (c) => (/[©®™]/.test(c) ? c : ""));

async function pdf({ titulo, subtitulo, texto, logo }) {
  const margem = 60;
  const doc = new PDFDocument({ size: "A4", margin: margem, bufferPages: true, info: { Title: titulo, Author: "Dr. Aedo Khouri" } });
  const partes = [];
  doc.on("data", (p) => partes.push(p));
  const fim = new Promise((ok, erro) => doc.on("end", ok).on("error", erro));
  doc.registerFont("n", INTER("400Regular")).registerFont("b", INTER("700Bold")).registerFont("i", INTER("400Regular_Italic"));
  const largura = doc.page.width - 2 * margem;
  const cabe = (h) => doc.y + h > doc.page.height - margem && doc.addPage();

  if (logo) {
    doc.image(LOGO, (doc.page.width - 150) / 2, margem - 14, { width: 150 });
    doc.y = margem + 100;
  }
  doc.font("b").fontSize(17).fillColor(AZUL).text(limpo(titulo), margem, doc.y, { width: largura, align: "center", features: SEM_LIGA });
  if (subtitulo) doc.moveDown(0.2).font("i").fontSize(11).fillColor("#555").text(limpo(subtitulo), { width: largura, align: "center", features: SEM_LIGA });
  doc.moveDown(1);

  const corrido = (t, x, w) => {
    const lista = trechos(limpo(t));
    lista.forEach((s, k) => {
      doc.font(s.b ? "b" : s.i ? "i" : "n").fontSize(10.5).fillColor("#1c1c1c");
      const op = { width: w, lineGap: 2, features: SEM_LIGA, continued: k < lista.length - 1 };
      k ? doc.text(s.t, op) : doc.text(s.t, x, doc.y, op);
    });
  };

  for (const b of blocos(texto)) {
    if (b.tipo === "quebra") doc.addPage();
    else if (b.tipo === "vazio") doc.moveDown(0.45);
    else if (b.tipo === "titulo") {
      cabe(60); // o título não fica sozinho no pé da página
      doc.moveDown(0.3).font("b").fontSize(b.nivel === 1 ? 13 : 11.5).fillColor(AZUL).text(limpo(b.texto), margem, doc.y, { width: largura, features: SEM_LIGA });
      doc.moveDown(0.25);
    } else if (b.tipo === "topico") {
      cabe(16);
      doc.font("n").fontSize(10.5).fillColor(AZUL).text("•", margem + 6, doc.y, { lineBreak: false });
      corrido(b.texto, margem + 22, largura - 22);
      doc.moveDown(0.2);
    } else if (b.tipo === "tabela") {
      doc.font("n").fontSize(9.5).fillColor("#1c1c1c");
      doc.x = margem;
      doc.table({
        data: b.linhas.map((l, r) => l.map((c) => (r ? limpo(c) : { text: limpo(c), font: { src: "b" }, backgroundColor: "#eaf1f9" }))),
        defaultStyle: { padding: 5, border: 0.5, borderColor: "#b8c4d4" },
        width: largura,
      });
      doc.x = margem;
      doc.moveDown(0.4);
    } else {
      corrido(b.texto, margem, largura);
      doc.moveDown(0.2);
    }
  }
  const { count } = doc.bufferedPageRange();
  for (let k = 0; count > 1 && k < count; k++) {
    doc.switchToPage(k);
    doc.page.margins.bottom = 0;
    doc.font("n").fontSize(8).fillColor("#777").text(`${k + 1} / ${count}`, margem, doc.page.height - 36, { width: largura, align: "center", lineBreak: false });
  }
  doc.end();
  await fim;
  return Buffer.concat(partes);
}

function word({ titulo, subtitulo, texto, logo }) {
  const runs = (t) => trechos(t).map((s) => new TextRun({ text: s.t, bold: s.b, italics: s.i }));
  const filhos = [];
  if (logo) filhos.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png", data: LOGO, transformation: { width: 180, height: 121 } })] }));
  filhos.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: titulo, bold: true, size: 34, color: "0B55A5" })] }));
  if (subtitulo) filhos.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: subtitulo, italics: true })] }));
  let quebrar = false;
  for (const b of blocos(texto)) {
    const extra = quebrar ? { pageBreakBefore: true } : {};
    if (b.tipo === "quebra") quebrar = true;
    else if (b.tipo === "vazio") continue;
    else if (b.tipo === "tabela") {
      if (quebrar) filhos.push(new Paragraph({ ...extra }));
      filhos.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: b.linhas.map((l, r) => new TableRow({ children: l.map((c) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: c, bold: !r })] })] })) })),
        }),
        new Paragraph({})
      );
      quebrar = false;
    } else {
      filhos.push(
        b.tipo === "titulo"
          ? new Paragraph({ ...extra, heading: b.nivel === 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, spacing: { before: 240, after: 100 }, children: [new TextRun({ text: b.texto, color: "0B55A5" })] })
          : new Paragraph({ ...extra, ...(b.tipo === "topico" && { bullet: { level: 0 } }), spacing: { after: 100 }, children: runs(b.texto) })
      );
      quebrar = false;
    }
  }
  return Packer.toBuffer(new Document({ creator: "Dr. Aedo Khouri", title: titulo, styles: { default: { document: { run: { font: "Calibri", size: 22 } } } }, sections: [{ children: filhos }] }));
}

export async function montarTexto(dados) {
  if (!String(dados.texto || "").trim()) throw new Error("o texto veio vazio");
  return dados.formato === "word" ? { conteudo: await word(dados), ext: "docx" } : { conteudo: await pdf(dados), ext: "pdf" };
}
