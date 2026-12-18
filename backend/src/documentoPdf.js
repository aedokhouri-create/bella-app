// Gera o relatório em PDF (A4), no formato dos documentos do Dr. Aedo: título,
// identificação, seções numeradas e assinatura. Reduz um pouco a letra para caber
// em uma página; se não couber, usa mais páginas sem separar a assinatura do texto.
import PDFDocument from "pdfkit";

const TROCAS = { "≥": ">=", "≤": "<=", "→": "->", "−": "-", "☐": "[ ]", "☑": "[x]", "✓": "x", "\u00a0": " ", "\u202f": " ", "\u2011": "-" };
// A fonte padrão do PDF cobre o português; o que ela não tem sairia como sujeira.
export function txt(valor) {
  return String(valor ?? "")
    .normalize("NFC")
    .replace(/[≥≤→−☐☑✓\u00a0\u202f\u2011]/g, (c) => TROCAS[c])
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff–—‘’‚“”„†‡•…‰‹›€™ŒœŠšŽžŸƒ]/gu, "");
}

function desenhar({ titulo, subtitulo, identificacao, secoes, fechamento }, letra) {
  const f = fechamento || {};
  const margem = 56;
  const doc = new PDFDocument({ size: "A4", margin: margem, bufferPages: true, info: { Title: txt(titulo || "Relatório médico"), Author: txt(f.nome || "Dr. Aedo Khouri") } });
  const largura = doc.page.width - margem * 2;
  const fundo = () => doc.page.height - margem;
  const azul = "#16264a";

  doc.font("Helvetica-Bold").fontSize(letra + 4).fillColor(azul).text(txt(titulo || "RELATÓRIO MÉDICO"), { align: "center" });
  if (subtitulo) doc.moveDown(0.2).font("Helvetica-Oblique").fontSize(letra).fillColor("#444").text(txt(subtitulo), { align: "center" });
  doc.moveDown(0.8);

  const colRotulo = largura * 0.3;
  for (const [rotulo, valor] of Object.entries(identificacao || {})) {
    if (valor == null || valor === "") continue;
    doc.fontSize(letra);
    const altura =
      Math.max(
        doc.font("Helvetica-Bold").heightOfString(txt(rotulo), { width: colRotulo - 12 }),
        doc.font("Helvetica").heightOfString(txt(valor), { width: largura - colRotulo - 12 })
      ) + 7;
    if (doc.y + altura > fundo()) doc.addPage();
    const y = doc.y;
    doc.rect(margem, y, colRotulo, altura).fillAndStroke("#eef1f7", "#c5ccda");
    doc.rect(margem + colRotulo, y, largura - colRotulo, altura).stroke("#c5ccda");
    doc.fillColor("#000").font("Helvetica-Bold").text(txt(rotulo), margem + 6, y + 4, { width: colRotulo - 12 });
    doc.font("Helvetica").text(txt(valor), margem + colRotulo + 6, y + 4, { width: largura - colRotulo - 12 });
    doc.x = margem;
    doc.y = y + altura;
  }

  const alturaAssinatura = (letra + 3) * 8;
  const lista = secoes || [];
  lista.forEach((s, i) => {
    doc.moveDown(0.8);
    if (doc.y + letra * 4 > fundo()) doc.addPage();
    doc.font("Helvetica-Bold").fontSize(letra + 0.5).fillColor(azul).text(`${i + 1}. ${txt(s.titulo).toUpperCase()}`, margem, doc.y, { width: largura });
    doc.moveDown(0.25).font("Helvetica").fontSize(letra).fillColor("#000");
    const paragrafos = txt(s.texto).split("\n").filter((p) => p.trim());
    paragrafos.forEach((p, j) => {
      const opcoes = { width: largura, align: "justify", lineGap: 1.5 };
      // O último parágrafo vai junto com a assinatura: ela nunca fica sozinha numa folha.
      if (i === lista.length - 1 && j === paragrafos.length - 1) {
        const h = doc.heightOfString(p, opcoes);
        if (h < 300 && doc.y + h + alturaAssinatura > fundo()) doc.addPage();
      }
      doc.text(p, margem, doc.y, opcoes);
      doc.moveDown(0.3);
    });
  });

  if (doc.y + alturaAssinatura > fundo()) doc.addPage();
  const local = [f.local || "Salvador/BA", f.data || "[data]"].join(", ");
  doc.moveDown(1).font("Helvetica").fontSize(letra).text(txt(local), margem, doc.y, { width: largura });
  doc.moveDown(2.6);
  const meio = margem + largura / 2;
  doc.moveTo(meio - 130, doc.y).lineTo(meio + 130, doc.y).stroke("#000");
  doc.moveDown(0.3).font("Helvetica-Bold").text(txt(f.nome || "Dr. Aedo Khouri"), { width: largura, align: "center" });
  doc.font("Helvetica").text(txt(f.especialidade || "Cirurgia da Mão e Microcirurgia Reconstrutiva"), { width: largura, align: "center" });
  doc.text(txt(f.crm || "CRM-BA 27014"), { width: largura, align: "center" });

  const paginas = doc.bufferedPageRange().count;
  if (paginas > 1) {
    for (let i = 0; i < paginas; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // senão o rodapé abre uma página nova
      doc.fontSize(8).fillColor("#666").text(`Página ${i + 1} de ${paginas}`, margem, doc.page.height - 34, { width: largura, align: "center", lineBreak: false });
    }
  }
  return { doc, paginas };
}

export function gerarPdf(dados) {
  let r;
  for (const letra of [11, 10.5, 10, 9.5]) {
    r = desenhar(dados, letra);
    if (r.paginas === 1) break;
  }
  if (r.paginas > 1) r = desenhar(dados, 10.5); // não coube: volta à letra confortável
  return new Promise((resolve, reject) => {
    const partes = [];
    r.doc.on("data", (p) => partes.push(p));
    r.doc.on("end", () => resolve(Buffer.concat(partes)));
    r.doc.on("error", reject);
    r.doc.end();
  });
}
