// Chamadas ao backend.
async function json(res) {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).erro || "Erro na requisição");
  return res.status === 204 ? null : res.json();
}

export const listarTarefas = () => fetch("/api/tarefas").then(json);

export const criarTarefa = (tarefa) =>
  fetch("/api/tarefas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(tarefa),
  }).then(json);

export const atualizarTarefa = (id, campos) =>
  fetch(`/api/tarefas/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(campos),
  }).then(json);

export const apagarTarefa = (id) => fetch(`/api/tarefas/${id}`, { method: "DELETE" }).then(json);

export const enviarMensagem = (message, history, imagens, pedidoId) =>
  fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history, imagens, pedidoId }),
  }).then(json);

// Busca a resposta de um pedido que ficou no servidor (ex.: ele saiu do app no meio).
export async function buscarResposta(pedidoId) {
  const fim = Date.now() + 8 * 60 * 1000;
  const esperar = () => new Promise((ok) => setTimeout(ok, 2500));
  while (Date.now() < fim) {
    let res;
    try {
      res = await fetch(`/api/chat/${pedidoId}`);
    } catch {
      await esperar(); // sem rede
      continue;
    }
    if (res.status === 202) continue; // ainda trabalhando; o servidor já esperou
    if ([502, 503, 504].includes(res.status)) {
      await esperar();
      continue;
    }
    return json(res);
  }
  throw new Error("Demorou demais. Veja na aba Relatórios se o documento ficou pronto.");
}

/* ---------------- Cofre (área secreta) ---------------- */
export const cofreStatus = () => fetch("/api/cofre/status").then(json);

export const cofreDefinir = (pin, pinAtual) =>
  fetch("/api/cofre/definir", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin, pinAtual }),
  }).then(json);

export const cofreVerificar = (pin) =>
  fetch("/api/cofre/verificar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  }).then(json);

export const cofreListarNotas = (pin) =>
  fetch("/api/cofre/notas", { headers: { "x-cofre-pin": pin } }).then(json);

export const cofreCriarNota = (pin, nota) =>
  fetch("/api/cofre/notas", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cofre-pin": pin },
    body: JSON.stringify(nota),
  }).then(json);

export const cofreAtualizarNota = (pin, id, nota) =>
  fetch(`/api/cofre/notas/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-cofre-pin": pin },
    body: JSON.stringify(nota),
  }).then(json);

export const cofreApagarNota = (pin, id) =>
  fetch(`/api/cofre/notas/${id}`, { method: "DELETE", headers: { "x-cofre-pin": pin } }).then(json);

export const cofreListarArquivos = (pin, notaId) =>
  fetch(`/api/cofre/notas/${notaId}/arquivos`, { headers: { "x-cofre-pin": pin } }).then(json);

export const cofreAnexarArquivo = (pin, notaId, arquivo) =>
  fetch(`/api/cofre/notas/${notaId}/arquivos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cofre-pin": pin },
    body: JSON.stringify(arquivo),
  }).then(json);

export const cofreBaixarArquivo = (pin, notaId, arquivoId) =>
  fetch(`/api/cofre/notas/${notaId}/arquivos/${arquivoId}/conteudo`, { headers: { "x-cofre-pin": pin } }).then(json);

export const cofreApagarArquivo = (pin, notaId, arquivoId) =>
  fetch(`/api/cofre/notas/${notaId}/arquivos/${arquivoId}`, { method: "DELETE", headers: { "x-cofre-pin": pin } }).then(
    json
  );

const postCofre = (url, corpo, pin) =>
  fetch(`/api/cofre${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(pin && { "x-cofre-pin": pin }) },
    body: JSON.stringify(corpo || {}),
  }).then(json);
export const cofreNovaRecuperacao = (pin) => postCofre("/recuperacao", null, pin);
export const cofreRecuperar = (codigo, pin) => postCofre("/recuperar", { codigo, pin });
export const cofreVersoes = (pin, id) => fetch(`/api/cofre/notas/${id}/versoes`, { headers: { "x-cofre-pin": pin } }).then(json);
export const cofreLixeira = (pin) => fetch("/api/cofre/lixeira", { headers: { "x-cofre-pin": pin } }).then(json);
export const cofreRestaurar = (pin, tipo, id) => postCofre(`/lixeira/${tipo}/${id}/restaurar`, null, pin);
export const cofreApagarDeVez = (pin, tipo, id) => fetch(`/api/cofre/lixeira/${tipo}/${id}`, { method: "DELETE", headers: { "x-cofre-pin": pin } }).then(json);

/* ---------------- Contatos (para WhatsApp) ---------------- */
export const listarContatos = () => fetch("/api/contatos").then(json);

export const criarContato = (contato) =>
  fetch("/api/contatos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(contato),
  }).then(json);

export const importarContatos = (contatos, conta) =>
  fetch("/api/contatos/importar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contatos, conta }),
  }).then(json);

export const apagarContato = (id) => fetch(`/api/contatos/${id}`, { method: "DELETE" }).then(json);

/* ---------------- Contas a pagar ---------------- */
export const listarContas = () => fetch("/api/contas").then(json);

export const criarConta = (conta) =>
  fetch("/api/contas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(conta),
  }).then(json);

export const atualizarConta = (id, campos) =>
  fetch(`/api/contas/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(campos),
  }).then(json);

export const apagarConta = (id) => fetch(`/api/contas/${id}`, { method: "DELETE" }).then(json);

/* ---------------- Contas fixas e gastos ---------------- */
export const listarFixas = () => fetch("/api/financas/fixas").then(json);
export const salvarFixa = (dados) =>
  fetch("/api/financas/fixas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) }).then(json);
export const listarGastos = (mes) => fetch(`/api/financas/gastos?de=${mes}&ate=${mes}`).then(json);
export const mudarCategoriaGasto = (id, categoria) =>
  fetch(`/api/financas/gastos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ categoria }) }).then(json);
export const apagarGasto = (id) => fetch(`/api/financas/gastos/${id}`, { method: "DELETE" }).then(json);
export const apagarFatura = (id) => fetch(`/api/financas/faturas/${id}`, { method: "DELETE" }).then(json);

/* ---------------- Backup ---------------- */
export const backupInfo = () => fetch("/api/backup/info").then(json);

/* ---------------- Memória de longo prazo ---------------- */
export const listarMemorias = () => fetch("/api/memorias").then(json);
export const apagarMemoria = (id) => fetch(`/api/memorias/${id}`, { method: "DELETE" }).then(json);

/* ---------------- Modelos de documento ---------------- */
export const listarModelos = () => fetch("/api/modelos").then(json);
export const apagarModelo = (id) => fetch(`/api/modelos/${id}`, { method: "DELETE" }).then(json);

/* ---------------- Voz natural (Google Cloud TTS) ---------------- */
export const vozStatus = () => fetch("/api/voz/vozes").then(json);
export const sintetizarVoz = (texto, voz) =>
  fetch("/api/voz/sintetizar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texto, voz }),
  }).then(json);

/* ---------------- Calendário automático ---------------- */
export const calendarioStatus = () => fetch("/api/calendario/status").then(json);

/* ---------------- Notificação push ---------------- */
export const pushChavePublica = () => fetch("/api/push/chave-publica").then(json);
export const pushInscrever = (inscricao) =>
  fetch("/api/push/inscrever", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(inscricao),
  }).then(json);
export const pushTestar = () => fetch("/api/push/testar", { method: "POST" }).then(json);

/* ---------------- Relatórios ---------------- */
const enviarJSON = (url, method, corpo) =>
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }).then(json);

export const listarRelatorios = () => fetch("/api/relatorios").then(json);
export const criarRelatorio = (dados) => enviarJSON("/api/relatorios", "POST", dados);
export const atualizarRelatorio = (id, dados) => enviarJSON(`/api/relatorios/${id}`, "PATCH", dados);
export const apagarRelatorio = (id) => fetch(`/api/relatorios/${id}`, { method: "DELETE" }).then(json);
export const importarRelatorios = (linhas) => enviarJSON("/api/relatorios/importar", "POST", { linhas });
export const apagarArquivoRelatorio = (id) => fetch(`/api/relatorios/arquivos/${id}`, { method: "DELETE" }).then(json);
export const anexarArquivoRelatorio = (id, arquivo) =>
  fetch(`/api/relatorios/${id}/arquivos`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-Nome-Arquivo": encodeURIComponent(arquivo.name) },
    body: arquivo,
  }).then(json);
export async function baixarArquivoRelatorio(id) {
  const res = await fetch(`/api/relatorios/arquivos/${id}`);
  if (!res.ok) throw new Error("Não consegui abrir o arquivo.");
  return res.blob();
}
export const listarCirurgias = (de, ate) => fetch(`/api/agenda/cirurgias?de=${de}&ate=${ate}`).then(json);
export const listarCompromissos = (de, ate) => fetch(`/api/agenda/google?de=${de}&ate=${ate}`).then(json);
export const listarContasJatai = () => fetch("/api/agenda/jatai").then(json);
