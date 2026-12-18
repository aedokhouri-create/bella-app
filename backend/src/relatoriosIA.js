// O que a Bella (no chat) e o Claude (pelo conector) fazem com os relatórios:
// consultar o controle e criar o documento já guardado na aba Relatórios.
import { montarDocx } from "./documentos.js";
import { gerarPdf } from "./documentoPdf.js";
import { PARA_RESOLVER, listarRelatorios, buscarRelatorio, criarRelatorio, guardarArquivo } from "./relatorios.js";

const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function textoConsultaRelatorios({ busca, grupo } = {}) {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  const achados = listarRelatorios().filter((r) => {
    if (grupo === "para_resolver" && !PARA_RESOLVER.includes(r.situacao)) return false;
    if (grupo === "aguardando" && r.situacao !== "Aguardando resposta") return false;
    const texto = semAcento([r.paciente, r.convenio, r.tipo, r.assunto].join(" "));
    return palavras.every((p) => texto.includes(p));
  });
  if (!achados.length) return "Nenhum relatório encontrado.";
  const linhas = achados.slice(0, 40).map((r) =>
    [
      `id ${r.id}`, r.data || "sem data", r.paciente, r.convenio, r.tipo, r.assunto, `situação: ${r.situacao}`,
      r.enviado_para && `enviado para: ${r.enviado_para}`, r.proximo_passo && `próximo passo: ${r.proximo_passo}`,
      `${r.arquivos.length} arquivo(s)`,
    ].filter(Boolean).join(" — ")
  );
  return `${achados.length} relatório(s)${achados.length > 40 ? ", mostrando os 40 mais recentes" : ""}:\n${linhas.join("\n")}`;
}

// Cria o arquivo e já guarda na aba Relatórios.
export async function gerarEGuardarDocumento({ controle, relatorio_id, formato, ...dados }) {
  const word = formato === "word";
  if (relatorio_id && !buscarRelatorio(relatorio_id)) throw new Error(`não existe relatório com id ${relatorio_id}`);
  const conteudo = word ? await montarDocx(dados) : await gerarPdf(dados);
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
  const relatorio = relatorio_id
    ? buscarRelatorio(relatorio_id)
    : criarRelatorio({ ...controle, data: hoje, medico: dados.fechamento?.nome || "Dr. Aedo Khouri", situacao: "Rascunho" });
  const nome = `${controle?.tipo || dados.titulo} - ${relatorio.paciente} - ${hoje.split("-").reverse().join("-")}.${word ? "docx" : "pdf"}`
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ");
  const arquivo = guardarArquivo(relatorio.id, nome, conteudo);
  return { relatorio, arquivo };
}
