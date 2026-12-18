// Lê a planilha de controle exportada em CSV e devolve linhas prontas para a Bella.
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const COLUNAS = {
  data: "data",
  paciente: "paciente",
  convenio: "convenio",
  "tipo de documento": "tipo",
  tipo: "tipo",
  assunto: "assunto",
  medico: "medico",
  "enviado para": "enviado_para",
  situacao: "situacao",
  "proximo passo / observacao": "proximo_passo",
  "proximo passo": "proximo_passo",
  "onde esta o arquivo": "local_arquivo",
};

function lerCSV(texto) {
  const t = texto.replace(/^\uFEFF/, "");
  const primeira = t.slice(0, t.indexOf("\n") + 1 || undefined);
  const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ";" : ",";
  const linhas = [];
  let linha = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n") { linha.push(campo); linhas.push(linha); linha = []; campo = ""; }
    else if (c !== "\r") campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

function dataISO(v) {
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : String(v).trim();
}

export function lerPlanilha(texto) {
  const linhas = lerCSV(texto);
  const iCab = linhas.findIndex((l) => l.some((c) => semAcento(c) === "paciente"));
  if (iCab < 0) return [];
  const campos = linhas[iCab].map((c) => COLUNAS[semAcento(c)]);
  return linhas.slice(iCab + 1).map((l) => {
    const r = {};
    l.forEach((v, i) => { if (campos[i]) r[campos[i]] = campos[i] === "data" ? dataISO(v) : v.trim(); });
    return r;
  }).filter((r) => r.paciente);
}

// "Recurso_Glosa_Maria_Silva_08-10-2026.pdf" -> paciente, tipo e data prováveis.
export function adivinharDoNome(nomeArquivo) {
  const nome = nomeArquivo.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ");
  const alvo = semAcento(nome);
  const d = nome.match(/(\d{2})-(\d{2})-(\d{4})/);
  const tipo = /glosa/.test(alvo) ? "Contestação de glosa"
    : /inss|afastamento/.test(alvo) ? "Relatório para INSS / afastamento"
    : /urgencia/.test(alvo) ? "Relatório de urgência / encaminhamento"
    : /orcamento/.test(alvo) ? "Orçamento"
    : /atestado/.test(alvo) ? "Atestado" : "";
  const paciente = nome
    .replace(/\d{2}-\d{2}-\d{4}/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/(^|[\s-])(c[oó]pia de|relat[oó]rios?|m[eé]dico|recurso|contesta[cç][aã]o|glosa|laudo|or[cç]amento|atestado|afastamento|inss|urg[eê]ncia|assinado|quesitos)(?=$|[\s-])/gi, " ")
    .replace(/[–-]/g, " ").replace(/\s+/g, " ").trim();
  return { paciente: paciente || nome, tipo, data: d ? `${d[3]}-${d[2]}-${d[1]}` : "" };
}
