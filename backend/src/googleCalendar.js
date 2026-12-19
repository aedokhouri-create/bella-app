// Sincronização automática com o Google Calendar via OAuth2.
// Diferente do Apple: precisa de um Client ID/Secret do Google Cloud (tela de
// consentimento) e de o doutor autorizar uma vez clicando em "Conectar Google Calendar".
import crypto from "node:crypto";
import { google } from "googleapis";
import { getConfig, setConfig } from "./db.js";

const CHAVE_REFRESH_TOKEN = "google_calendar_refresh_token";
const CHAVE_ESCOPOS = "google_escopos";
const ESCOPO_CALENDARIO = "https://www.googleapis.com/auth/calendar.events";
const ESCOPO_DRIVE = "https://www.googleapis.com/auth/drive.file"; // só os arquivos que a Bella criar

function limpar(valor) {
  return valor?.replace(/[^\x21-\x7E]/g, "").trim();
}

function credenciaisApp() {
  const clientId = limpar(process.env.GOOGLE_CLIENT_ID);
  const clientSecret = limpar(process.env.GOOGLE_CLIENT_SECRET);
  const redirectUri = limpar(process.env.GOOGLE_REDIRECT_URI);
  if (!clientId || !clientSecret || !redirectUri) return null;
  return { clientId, clientSecret, redirectUri };
}

export function googleAtivo() {
  return !!credenciaisApp();
}

export function googleConectado() {
  return googleAtivo() && !!getConfig(CHAVE_REFRESH_TOKEN);
}

export function driveAutorizado() {
  return googleConectado() && (getConfig(CHAVE_ESCOPOS) || "").split(" ").includes(ESCOPO_DRIVE);
}

// Código de uso único: garante que a resposta do Google é a de um pedido feito aqui.
// Sem isso, um link malicioso poderia ligar a Bella ao Google de outra pessoa.
let pedido = null;

function novoClienteOAuth() {
  const cred = credenciaisApp();
  if (!cred) return null;
  return new google.auth.OAuth2(cred.clientId, cred.clientSecret, cred.redirectUri);
}

export function urlAutorizacao() {
  const client = novoClienteOAuth();
  if (!client) return null;
  pedido = { estado: crypto.randomBytes(24).toString("hex"), expira: Date.now() + 10 * 60 * 1000 };
  return client.generateAuthUrl({
    state: pedido.estado,
    access_type: "offline",
    prompt: "consent", // garante que sempre devolve um refresh_token, mesmo em reconexões
    scope: [ESCOPO_CALENDARIO, ESCOPO_DRIVE],
  });
}

export async function concluirAutorizacao(code, estado) {
  const valido = pedido && pedido.estado === estado && pedido.expira > Date.now();
  pedido = null;
  if (!valido) throw new Error("O pedido expirou. Volte à Bella e toque em Conectar de novo.");
  const client = novoClienteOAuth();
  if (!client) throw new Error("Google Calendar não está configurado no servidor.");
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error(
      "O Google não devolveu um token permanente. Desconecte o acesso da Bella em myaccount.google.com/permissions e tente conectar de novo."
    );
  }
  setConfig(CHAVE_REFRESH_TOKEN, tokens.refresh_token);
  setConfig(CHAVE_ESCOPOS, tokens.scope || "");
  setConfig("google_agenda_erro", "");
  clienteAutenticadoCache = null; // a próxima chamada já usa a conexão nova
}

let clienteAutenticadoCache = null;
export async function obterClienteAutenticado() {
  if (!googleConectado()) return null;
  if (!clienteAutenticadoCache) {
    const client = novoClienteOAuth();
    client.setCredentials({ refresh_token: getConfig(CHAVE_REFRESH_TOKEN) });
    clienteAutenticadoCache = client;
  }
  return clienteAutenticadoCache;
}

async function obterCalendarioApi() {
  const auth = await obterClienteAutenticado();
  if (!auth) return null;
  return google.calendar({ version: "v3", auth });
}

const MARCA = { private: { bella: "1" } }; // reconhece depois o que foi criado pela Bella

function montarEvento({ titulo, descricao, data, hora }) {
  if (hora) {
    const inicio = `${data}T${hora}:00`;
    const [h, m] = hora.split(":").map(Number);
    const fimData = new Date(`${data}T${hora}:00`);
    fimData.setHours(fimData.getHours() + 1);
    const fim = fimData.toISOString().slice(0, 19);
    return {
      summary: titulo,
      description: descricao || undefined,
      extendedProperties: MARCA,
      start: { dateTime: inicio, timeZone: "America/Bahia" },
      end: { dateTime: fim, timeZone: "America/Bahia" },
    };
  }
  return {
    summary: titulo,
    description: descricao || undefined,
    extendedProperties: MARCA,
    start: { date: data },
    end: { date: data },
  };
}

// Cria ou atualiza o evento. Retorna o id do evento no Google, ou null se
// desconectado/falhou (nunca lança — é sempre "melhor esforço").
export async function sincronizarEvento({ idExistente, titulo, descricao, data, hora }) {
  if (!data) return null;
  try {
    const calendar = await obterCalendarioApi();
    if (!calendar) return null;
    const corpo = montarEvento({ titulo, descricao, data, hora });
    if (idExistente) {
      const resp = await calendar.events.update({ calendarId: "primary", eventId: idExistente, requestBody: corpo });
      return resp.data.id;
    }
    const resp = await calendar.events.insert({ calendarId: "primary", requestBody: corpo });
    return resp.data.id;
  } catch (erro) {
    console.warn("[calendário Google] não consegui sincronizar:", erro.message);
    return null;
  }
}

export async function apagarEvento(id) {
  if (!id) return;
  try {
    const calendar = await obterCalendarioApi();
    if (!calendar) return;
    await calendar.events.delete({ calendarId: "primary", eventId: id });
  } catch (erro) {
    console.warn("[calendário Google] não consegui apagar evento:", erro.message);
  }
}
