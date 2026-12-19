// Lê os compromissos da agenda principal do Google do Aedo (só leitura).
// A permissão já concedida (calendar.events) cobre isto: não precisa reconectar.
import { google } from "googleapis";
import { getConfig, setConfig, idsNoGoogle } from "./db.js";
import { googleConectado, obterClienteAutenticado } from "./googleCalendar.js";

const FUSO = "America/Bahia"; // sem horário de verão: sempre -03:00
const CHAVE_ERRO = "google_agenda_erro";
const RECONECTAR = "O Google pediu para conectar de novo. Na Bella, toque nos três pontinhos, em “Backup, calendário e avisos” e em Conectar Google.";

export const agendaErro = () => getConfig(CHAVE_ERRO) || null;

const maisDias = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

// O que a própria Bella criou já aparece como tarefa ou conta: não repete.
const criadoPelaBella = (e, ids) =>
  e.extendedProperties?.private?.bella === "1" || ids.has(e.id) || e.description === "Conta a pagar (Bella)";

export function simplificar(e) {
  const diaTodo = !!e.start?.date;
  const inicio = e.start?.date || e.start?.dateTime;
  const final = e.end?.date || e.end?.dateTime || inicio;
  const data = inicio.slice(0, 10);
  let fim = final.slice(0, 10);
  // No Google o fim é "até antes de": dia inteiro e o que acaba à meia-noite terminam na véspera.
  if (fim > data && (diaTodo || final.slice(11, 16) === "00:00")) fim = maisDias(fim, -1);
  return {
    id: e.id,
    titulo: e.summary || "Compromisso sem título",
    data,
    fim: fim < data ? data : fim,
    hora: diaTodo ? null : inicio.slice(11, 16),
    horaFim: diaTodo ? null : final.slice(11, 16),
    local: e.location || null,
  };
}

// Compromissos que tocam o período (de e ate inclusive). Lança se o Google não responder.
export async function listarCompromissos(de, ate) {
  if (!googleConectado()) return [];
  try {
    const calendar = google.calendar({ version: "v3", auth: await obterClienteAutenticado() });
    const ids = idsNoGoogle();
    const lista = [];
    let pageToken;
    do {
      const { data } = await calendar.events.list(
        {
          calendarId: "primary",
          timeMin: `${de}T00:00:00-03:00`,
          timeMax: `${maisDias(ate, 1)}T00:00:00-03:00`,
          timeZone: FUSO,
          singleEvents: true, // abre os que se repetem, um por dia
          orderBy: "startTime",
          maxResults: 250,
          pageToken,
        },
        { timeout: 12000 }
      );
      for (const e of data.items || []) {
        if (e.status === "cancelled" || e.eventType === "workingLocation" || criadoPelaBella(e, ids)) continue;
        if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
        lista.push(simplificar(e));
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    if (agendaErro()) setConfig(CHAVE_ERRO, "");
    return lista;
  } catch (erro) {
    const semAcesso = /invalid_grant|insufficient|invalid authentication/i.test(`${erro.message} ${erro.response?.data?.error || ""}`) || [401, 403].includes(Number(erro.status ?? erro.code));
    if (semAcesso) setConfig(CHAVE_ERRO, RECONECTAR);
    console.warn("[agenda Google] não consegui ler:", erro.message);
    throw new Error(semAcesso ? RECONECTAR : "Não consegui ler o Google Agenda agora.");
  }
}
