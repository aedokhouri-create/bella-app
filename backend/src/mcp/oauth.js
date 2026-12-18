// Autorização (OAuth 2.1) do conector da Bella para o Claude.
//
// Como funciona, do ponto de vista do Dr. Aedo:
// 1. No Claude, ele adiciona um conector personalizado com o endereço
//    https://<bella>/mcp.
// 2. O Claude abre uma página da Bella pedindo a SENHA DA BELLA (a mesma do app).
// 3. Com a senha certa, a Bella entrega ao Claude uma chave de acesso que vale
//    1 hora e é renovada sozinha por até 30 dias.
//
// Segurança:
// - Sem a senha da Bella, ninguém liga o conector. A senha divide a trava de
//   tentativas do login do app (5 erros = 15 minutos bloqueado).
// - Só aceitamos devolver a autorização para endereços do próprio Claude
//   (claude.ai e claude.com) — assim um site falso não consegue usar a página da
//   Bella para pegar uma chave. Dá para mudar em MCP_REDIRECT_HOSTS.
// - As chaves ficam guardadas só como hash (SHA-256) no banco.
// - "Sair de todos os aparelhos" no app também desliga o conector: as chaves
//   guardam a versão da sessão e deixam de valer quando ela muda.
import crypto from "node:crypto";
import db from "../db.js";
import { conferirSenhaComTrava, versaoSessao } from "../auth.js";
import { InvalidGrantError, InvalidTokenError, InvalidClientMetadataError } from "@modelcontextprotocol/sdk/server/auth/errors.js";

const ACESSO_SEG = 60 * 60; // 1 hora
const RENOVACAO_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const CODIGO_MS = 5 * 60 * 1000; // código de autorização: 5 minutos, uso único
const PEDIDO_MS = 10 * 60 * 1000; // tempo para digitar a senha na página

db.exec(`
  CREATE TABLE IF NOT EXISTS mcp_clientes (
    client_id TEXT PRIMARY KEY,
    dados TEXT NOT NULL,          -- JSON com o cadastro do cliente (nome, redirect_uris...)
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS mcp_tokens (
    hash TEXT PRIMARY KEY,        -- SHA-256 do token; o token em si nunca é guardado
    tipo TEXT NOT NULL,           -- acesso | renovacao
    client_id TEXT NOT NULL,
    recurso TEXT,
    versao TEXT NOT NULL,         -- versão da sessão da Bella quando foi emitido
    expira_em INTEGER NOT NULL,   -- epoch em ms
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Sem form-action: depois da senha o navegador é redirecionado ao Claude, e
// form-action bloquearia esse redirecionamento.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
const aleatorio = () => crypto.randomBytes(32).toString("base64url");

function hostsPermitidos() {
  return (process.env.MCP_REDIRECT_HOSTS || "claude.ai,claude.com")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function redirectPermitido(uri) {
  try {
    const u = new URL(uri);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:") return false;
    return hostsPermitidos().some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/* ---------------- Clientes (cadastro dinâmico do Claude) ---------------- */
const clientsStore = {
  getClient(clientId) {
    const linha = db.prepare("SELECT dados FROM mcp_clientes WHERE client_id = ?").get(clientId);
    return linha ? JSON.parse(linha.dados) : undefined;
  },
  registerClient(cliente) {
    const uris = cliente.redirect_uris || [];
    if (!uris.length || !uris.every(redirectPermitido)) {
      throw new InvalidClientMetadataError(
        "Este servidor só autoriza o Claude (endereços de retorno em claude.ai ou claude.com)."
      );
    }
    // A biblioteca gera client_id/secret antes de chamar esta função.
    const client_id = cliente.client_id || crypto.randomUUID();
    const completo = { ...cliente, client_id, client_id_issued_at: Math.floor(Date.now() / 1000) };
    db.prepare("INSERT OR REPLACE INTO mcp_clientes (client_id, dados) VALUES (?, ?)").run(
      client_id,
      JSON.stringify(completo)
    );
    // Limita o crescimento: mantém só os 20 cadastros mais recentes.
    db.prepare(
      "DELETE FROM mcp_clientes WHERE client_id NOT IN (SELECT client_id FROM mcp_clientes ORDER BY criado_em DESC LIMIT 20)"
    ).run();
    return completo;
  },
};

/* ---------------- Pedidos pendentes e códigos (só em memória) ---------------- */
// Se o servidor reiniciar no meio, basta clicar em "Conectar" de novo no Claude.
const pedidos = new Map(); // id -> { client, params, expira }
const codigos = new Map(); // hash(codigo) -> { clientId, params, expira }

function limparVencidos() {
  const agora = Date.now();
  for (const [k, v] of pedidos) if (v.expira < agora) pedidos.delete(k);
  for (const [k, v] of codigos) if (v.expira < agora) codigos.delete(k);
}

function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function paginaAutorizacao({ pedidoId, nomeCliente, destino, erro }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conectar ao Claude — Bella</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; background: #f2f7f7; color: #1d3b3b; margin: 0;
         min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  main { background: #fff; border-radius: 16px; padding: 28px; max-width: 380px; width: calc(100% - 40px);
         box-shadow: 0 6px 24px rgba(0,0,0,.08); }
  h1 { font-size: 1.25rem; margin: 0 0 12px; }
  p { line-height: 1.45; margin: 0 0 12px; }
  ul { padding-left: 20px; margin: 0 0 16px; line-height: 1.5; }
  input { width: 100%; box-sizing: border-box; font-size: 1rem; padding: 12px; border: 1px solid #b9cfcf;
          border-radius: 10px; margin-bottom: 12px; }
  button { width: 100%; font-size: 1rem; padding: 12px; border: 0; border-radius: 10px; background: #0f766e;
           color: #fff; font-weight: 600; }
  .erro { color: #b42318; font-weight: 600; }
  .pequeno { font-size: .85rem; color: #5b7676; }
</style>
</head>
<body>
<main>
  <h1>Conectar a Bella ao Claude</h1>
  <p><strong>${escapar(nomeCliente)}</strong> pede acesso à sua Bella para:</p>
  <ul>
    <li>ver e criar tarefas e contas a pagar</li>
    <li>marcar tarefas como feitas e contas como pagas</li>
    <li>ver as cirurgias do dia no CMOT</li>
    <li>ver contatos e memórias da Bella</li>
    <li>ver o controle de relatórios e guardar relatórios novos (com dados de pacientes)</li>
  </ul>
  <p class="pequeno">O cofre (apólices, senhas e arquivos secretos) continua fechado: o conector não tem acesso a ele.
  Depois de autorizar, você volta para ${escapar(destino)}.</p>
  ${erro ? `<p class="erro">${escapar(erro)}</p>` : ""}
  <form method="post" action="/mcp-autorizar">
    <input type="hidden" name="pedido" value="${escapar(pedidoId)}">
    <input type="password" name="senha" placeholder="Senha da Bella" autocomplete="current-password" required autofocus>
    <button type="submit">Autorizar</button>
  </form>
</main>
</body>
</html>`;
}

/* ---------------- Emissão e conferência de tokens ---------------- */
function emitirTokens(clientId, recurso) {
  const acesso = aleatorio();
  const renovacao = aleatorio();
  const versao = versaoSessao();
  const inserir = db.prepare(
    "INSERT INTO mcp_tokens (hash, tipo, client_id, recurso, versao, expira_em) VALUES (?, ?, ?, ?, ?, ?)"
  );
  inserir.run(hash(acesso), "acesso", clientId, recurso || null, versao, Date.now() + ACESSO_SEG * 1000);
  inserir.run(hash(renovacao), "renovacao", clientId, recurso || null, versao, Date.now() + RENOVACAO_MS);
  db.prepare("DELETE FROM mcp_tokens WHERE expira_em < ?").run(Date.now());
  return { access_token: acesso, token_type: "Bearer", expires_in: ACESSO_SEG, refresh_token: renovacao };
}

function buscarToken(token, tipo) {
  if (!token) return null;
  const linha = db.prepare("SELECT * FROM mcp_tokens WHERE hash = ? AND tipo = ?").get(hash(token), tipo);
  if (!linha) return null;
  if (linha.expira_em < Date.now() || linha.versao !== versaoSessao()) {
    db.prepare("DELETE FROM mcp_tokens WHERE hash = ?").run(linha.hash);
    return null;
  }
  return linha;
}

/* ---------------- Provedor usado pelo mcpAuthRouter da biblioteca ---------------- */
export const provedorOAuth = {
  get clientsStore() {
    return clientsStore;
  },

  // A biblioteca já validou client_id e redirect_uri. Mostramos a página da senha.
  async authorize(client, params, res) {
    limparVencidos();
    if (!redirectPermitido(params.redirectUri)) {
      res.status(400).send("Endereço de retorno não permitido.");
      return;
    }
    const pedidoId = aleatorio();
    pedidos.set(pedidoId, { client, params, expira: Date.now() + PEDIDO_MS });
    res
      .status(200)
      .set("Content-Type", "text/html; charset=utf-8")
      .set("X-Frame-Options", "DENY")
      .set("Content-Security-Policy", CSP)
      .send(
        paginaAutorizacao({
          pedidoId,
          nomeCliente: client.client_name || "Claude",
          destino: new URL(params.redirectUri).hostname,
        })
      );
  },

  async challengeForAuthorizationCode(client, codigo) {
    const c = codigos.get(hash(codigo));
    if (!c || c.clientId !== client.client_id || c.expira < Date.now()) {
      throw new InvalidGrantError("Código de autorização inválido ou vencido.");
    }
    return c.params.codeChallenge;
  },

  async exchangeAuthorizationCode(client, codigo, _verifier, redirectUri, recurso) {
    const chave = hash(codigo);
    const c = codigos.get(chave);
    codigos.delete(chave); // uso único
    if (!c || c.clientId !== client.client_id || c.expira < Date.now()) {
      throw new InvalidGrantError("Código de autorização inválido ou vencido.");
    }
    if (redirectUri && redirectUri !== c.params.redirectUri) {
      throw new InvalidGrantError("redirect_uri diferente do usado na autorização.");
    }
    const r = (recurso || c.params.resource)?.href;
    return emitirTokens(client.client_id, r);
  },

  async exchangeRefreshToken(client, tokenRenovacao, _scopes, recurso) {
    const linha = buscarToken(tokenRenovacao, "renovacao");
    if (!linha || linha.client_id !== client.client_id) {
      throw new InvalidGrantError("Token de renovação inválido ou vencido.");
    }
    // Rotação: o token de renovação usado deixa de valer.
    db.prepare("DELETE FROM mcp_tokens WHERE hash = ?").run(linha.hash);
    return emitirTokens(client.client_id, recurso?.href || linha.recurso);
  },

  async verifyAccessToken(token) {
    const linha = buscarToken(token, "acesso");
    if (!linha) throw new InvalidTokenError("Token inválido ou vencido.");
    return {
      token,
      clientId: linha.client_id,
      scopes: [],
      expiresAt: Math.floor(linha.expira_em / 1000),
      resource: linha.recurso ? new URL(linha.recurso) : undefined,
    };
  },

  async revokeToken(client, { token }) {
    db.prepare("DELETE FROM mcp_tokens WHERE hash = ? AND client_id = ?").run(hash(token), client.client_id);
  },
};

// Recebe o formulário da senha (POST /mcp-autorizar) e, se estiver certa, devolve
// o Claude ao endereço de retorno com o código de autorização.
export function receberAutorizacao(req, res) {
  limparVencidos();
  const { pedido: pedidoId, senha } = req.body || {};
  const pedido = pedidoId ? pedidos.get(pedidoId) : null;
  if (!pedido) {
    return res
      .status(400)
      .set("Content-Type", "text/html; charset=utf-8")
      .send("<p>Este pedido de conexão venceu. Volte ao Claude e clique em Conectar de novo.</p>");
  }
  const r = conferirSenhaComTrava(senha);
  if (!r.ok) {
    return res
      .status(r.status)
      .set("Content-Type", "text/html; charset=utf-8")
      .set("X-Frame-Options", "DENY")
      .set("Content-Security-Policy", CSP)
      .send(
        paginaAutorizacao({
          pedidoId,
          nomeCliente: pedido.client.client_name || "Claude",
          destino: new URL(pedido.params.redirectUri).hostname,
          erro: r.erro,
        })
      );
  }
  pedidos.delete(pedidoId);
  const codigo = aleatorio();
  codigos.set(hash(codigo), { clientId: pedido.client.client_id, params: pedido.params, expira: Date.now() + CODIGO_MS });
  const destino = new URL(pedido.params.redirectUri);
  destino.searchParams.set("code", codigo);
  if (pedido.params.state) destino.searchParams.set("state", pedido.params.state);
  res.redirect(302, destino.href);
}
