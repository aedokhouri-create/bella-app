// Fazenda Jataí: lê as contas a pagar pendentes, com o login do Dr. Aedo.
// Só leitura. O Jataí não tem nenhuma chave da Bella, então quem usa o app de lá
// não vê nada daqui.
const JATAI_URL = process.env.JATAI_BASE_URL || "https://jatai-app-mv0g.onrender.com";
const ESPERA_MS = 25000; // não prende a Bella se o Jataí estiver fora do ar

// Mesma limpeza do cmot.js: o painel do Render às vezes cola caracteres invisíveis.
const limpar = (v) => v?.replace(/[^\x21-\x7E]/g, "").trim();

let token = null;

export function jataiAtivo() {
  return !!(limpar(process.env.JATAI_EMAIL) && limpar(process.env.JATAI_SENHA));
}

async function login() {
  const resp = await fetch(`${JATAI_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: limpar(process.env.JATAI_EMAIL), senha: limpar(process.env.JATAI_SENHA) }),
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  if (!resp.ok) throw new Error("Não consegui entrar no Jataí (confira JATAI_EMAIL e JATAI_SENHA).");
  token = (await resp.json()).token;
}

// Contas pendentes com vencimento até a data (inclui as atrasadas), da mais antiga para a mais nova.
export async function listarContasJatai(ate) {
  if (!jataiAtivo()) return [];
  if (!token) await login();
  const buscar = () =>
    fetch(`${JATAI_URL}/api/contas?status=PENDENTE`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(ESPERA_MS),
    });
  let resp = await buscar();
  if (resp.status === 401) {
    await login();
    resp = await buscar();
  }
  if (!resp.ok) throw new Error(`O Jataí respondeu com erro (${resp.status}).`);
  return (await resp.json())
    .filter((c) => c.status === "PENDENTE" && c.vencimento)
    .map((c) => ({ id: c.id, titulo: c.titulo, valor: c.valor ?? null, vencimento: c.vencimento.slice(0, 10) }))
    .filter((c) => !ate || c.vencimento <= ate)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
}
