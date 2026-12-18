// Receita em PDF (A4) com o logotipo do Instituto Khouri. Simples: uma via.
// Antimicrobiano e controle especial: duas vias, uma por página.
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
import { txt } from "./documentoPdf.js";

const LOGO = fileURLToPath(new URL("./assets/logo-instituto.jpg", import.meta.url));
const AZUL = "#0057a8";
const FALTA = "[____]";

const TITULOS = {
  simples: "RECEITUÁRIO",
  antimicrobiano: "RECEITUÁRIO",
  controle_especial: "RECEITUÁRIO DE CONTROLE ESPECIAL",
};

function via(doc, d, rotulo) {
  const m = 56;
  const larg = doc.page.width - m * 2;
  const especial = d.tipo === "controle_especial";
  const campo = (nome, valor) => {
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#000").text(`${nome}: `, m, doc.y, { continued: true, width: larg });
    doc.font("Helvetica").text(txt(valor || FALTA)).moveDown(0.25);
  };

  doc.image(LOGO, doc.page.width / 2 - 62, 34, { width: 124 });
  doc.y = 128;
  doc.font("Helvetica-Bold").fontSize(14).fillColor(AZUL).text(TITULOS[d.tipo], m, doc.y, { width: larg, align: "center" });
  if (rotulo) doc.font("Helvetica").fontSize(9.5).fillColor("#444").text(rotulo, { width: larg, align: "center" });
  doc.moveDown(0.9);

  if (especial) {
    campo("Emitente", `${d.medico}, ${d.crm}`);
    campo("Endereço e telefone", d.endereco_emitente);
    doc.moveDown(0.3);
  }
  campo("Paciente", d.paciente);
  if (especial || d.endereco_paciente) campo("Endereço", d.endereco_paciente);
  if (d.tipo === "antimicrobiano" || d.idade_sexo) campo("Idade e sexo", d.idade_sexo);
  doc.moveDown(0.5);
  doc.moveTo(m, doc.y).lineTo(m + larg, doc.y).lineWidth(0.8).stroke("#c5ccda");
  doc.moveDown(0.9);

  if (d.uso) doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#000").text(txt(d.uso), m, doc.y, { width: larg }).moveDown(0.6);
  d.itens.forEach((it, i) => {
    doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#000").text(txt(`${i + 1}. ${it.medicamento}`), m, doc.y, { width: larg });
    doc.font("Helvetica").fontSize(11);
    doc.text(txt(`Quantidade: ${it.quantidade || FALTA}`), m + 16, doc.y + 2, { width: larg - 16 });
    doc.text(txt(it.posologia || `Posologia: ${FALTA}`), m + 16, doc.y + 2, { width: larg - 16, lineGap: 1.5 });
    doc.moveDown(0.8);
  });
  if (d.observacoes) doc.font("Helvetica-Oblique").fontSize(10.5).text(txt(d.observacoes), m, doc.y, { width: larg });

  // Parte de baixo em lugar fixo; se o texto chegar nela, vai para outra folha.
  const altura = especial ? 250 : 120;
  const topo = doc.page.height - 50 - altura;
  if (doc.y > topo - 10) doc.addPage();
  doc.fontSize(11).font("Helvetica").fillColor("#000").text(txt(`${d.local}, ${d.data}`), m, topo, { width: larg });
  const meio = m + larg / 2;
  doc.moveTo(meio - 130, topo + 58).lineTo(meio + 130, topo + 58).lineWidth(0.8).stroke("#000");
  doc.font("Helvetica-Bold").text(txt(d.medico), m, topo + 63, { width: larg, align: "center" });
  doc.font("Helvetica").fontSize(10).text("Cirurgia da Mão e Microcirurgia Reconstrutiva", { width: larg, align: "center" });
  doc.text(txt(d.crm), { width: larg, align: "center" });

  if (especial) {
    const y = topo + 122;
    const l = (larg - 12) / 2;
    const quadro = (x, titulo, linhas) => {
      doc.rect(x, y, l, 122).lineWidth(0.8).stroke("#888");
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#000").text(titulo, x + 8, y + 7, { width: l - 16 });
      linhas.forEach((t, i) => doc.font("Helvetica").fontSize(9).text(t, x + 8, y + 27 + i * 18, { width: l - 16, lineBreak: false }));
    };
    quadro(m, "IDENTIFICAÇÃO DO COMPRADOR", ["Nome: ______________________________", "RG: ______________  Órgão: ___________", "Endereço: ___________________________", "Cidade: ___________________  UF: _____", "Telefone: ____________________________"]);
    quadro(m + l + 12, "IDENTIFICAÇÃO DO FORNECEDOR", ["", "", "", "____________________________________", "Assinatura do farmacêutico   Data ___/___/___"]);
  }
}

export function gerarReceitaPdf(dados) {
  const d = { medico: "Dr. Aedo Khouri", crm: "CRM-BA 27014", local: "Salvador/BA", ...dados };
  if (!TITULOS[d.tipo]) d.tipo = "simples";
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: "Receita", Author: txt(d.medico) } });
  const pronto = new Promise((resolve, reject) => {
    const partes = [];
    doc.on("data", (p) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
  });
  const vias = d.tipo === "simples" ? [""] : ["1ª via: retenção da farmácia", "2ª via: orientação ao paciente"];
  vias.forEach((rotulo, i) => {
    if (i) doc.addPage();
    via(doc, d, rotulo);
  });
  doc.end();
  return pronto;
}
