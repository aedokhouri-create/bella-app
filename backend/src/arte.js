// Transforma o SVG desenhado pela Bella em PNG (ou PDF para imprimir).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderAsync } from "@resvg/resvg-js";
import PDFDocument from "pdfkit";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");
const TAMANHOS = { quadrado: [1080, 1080], vertical: [1080, 1350], story: [1080, 1920], horizontal: [1600, 900], a4: [1240, 1754] };
const FONTES = fs.readdirSync(path.join(ASSETS, "fontes")).filter((f) => f.endsWith(".ttf")).map((f) => path.join(ASSETS, "fontes", f));
const LOGOS = Object.fromEntries(
  [["logo", "logo-cor.png"], ["logo-branca", "logo-branca.png"]].map(([k, f]) => [k, `data:image/png;base64,${fs.readFileSync(path.join(ASSETS, f)).toString("base64")}`])
);

// Só entram as imagens que nós fornecemos: nenhum endereço de internet nem arquivo do servidor.
export function prepararSvg(svg, [w, h], fotos = []) {
  const inicio = svg.indexOf("<svg");
  const fim = svg.lastIndexOf("</svg>");
  if (inicio < 0 || fim < 0) throw new Error("o SVG veio incompleto");
  const imagens = fotos.filter((f) => f.mediaType.startsWith("image/"));
  return svg
    .slice(inicio, fim + 6)
    .replace(/\s(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gs, (_, __, alvo) => {
      const a = alvo.trim();
      if (a.startsWith("#")) return ` href="${a.replace(/"/g, "")}"`;
      if (LOGOS[a]) return ` href="${LOGOS[a]}"`;
      const n = a.match(/^foto:(\d+)$/);
      if (!n) return "";
      const f = imagens[n[1] - 1];
      if (!f) throw new Error(`não existe a foto ${n[1]} nesta conversa`);
      return ` href="data:${f.mediaType};base64,${f.base64}"`;
    })
    .replace(/<svg\b[^>]*>/, (tag) =>
      tag
        .replace(/\s(?:width|height|viewBox|xmlns)\s*=\s*(["']).*?\1/gs, "")
        .replace("<svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"`)
    );
}

const desenhar = async (svg, largura) =>
  (await renderAsync(svg, { fitTo: { mode: "width", value: largura }, font: { fontFiles: FONTES, loadSystemFonts: false, defaultFontFamily: "Montserrat" } })).asPng();

export async function montarArte({ svg, formato, arquivo }, fotos) {
  const tamanho = TAMANHOS[formato] || TAMANHOS.quadrado;
  const pronto = prepararSvg(String(svg || ""), tamanho, fotos);
  const [png, previa] = [await desenhar(pronto, tamanho[0] * 1.5), await desenhar(pronto, 900)];
  if (arquivo !== "pdf") return { conteudo: png, ext: "png", previa };
  const pagina = formato === "a4" ? [595.28, 841.89] : tamanho.map((x) => x / 2);
  const doc = new PDFDocument({ size: pagina, margin: 0 });
  const partes = [];
  doc.on("data", (p) => partes.push(p));
  const fim = new Promise((ok, erro) => doc.on("end", ok).on("error", erro));
  doc.image(png, 0, 0, { width: pagina[0], height: pagina[1] });
  doc.end();
  await fim;
  return { conteudo: Buffer.concat(partes), ext: "pdf", previa };
}
