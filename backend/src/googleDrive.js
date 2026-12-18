// Cópia dos relatórios no Google Drive do Dr. Aedo, numa pasta criada pela Bella.
// A permissão pedida (drive.file) só alcança o que a própria Bella criou: ela não
// enxerga os outros arquivos do Drive dele.
import { google } from "googleapis";
import { Readable } from "node:stream";
import { getConfig, setConfig } from "./db.js";
import { obterClienteAutenticado, driveAutorizado } from "./googleCalendar.js";

const PASTA = "Bella – Relatórios";
const CHAVE_PASTA = "google_drive_pasta_id";
const CHAVE_ERRO = "google_drive_erro";

export const driveErro = () => getConfig(CHAVE_ERRO) || null;
export const registrarErroDrive = (texto) => setConfig(CHAVE_ERRO, texto || "");

async function api() {
  if (!driveAutorizado()) return null;
  return google.drive({ version: "v3", auth: await obterClienteAutenticado() });
}

// A pasta é achada pelo id, então ele pode renomear ou mudar de lugar. Se for
// apagada, a Bella cria outra.
async function idDaPasta(drive) {
  const id = getConfig(CHAVE_PASTA);
  if (id) {
    try {
      const { data } = await drive.files.get({ fileId: id, fields: "id,trashed" });
      if (!data.trashed) return id;
    } catch (erro) {
      if (Number(erro.code ?? erro.status) !== 404) throw erro;
    }
  }
  const { data } = await drive.files.create({
    requestBody: { name: PASTA, mimeType: "application/vnd.google-apps.folder" },
    fields: "id",
  });
  setConfig(CHAVE_PASTA, data.id);
  return data.id;
}

// Envia um lote. "aoEnviar" é chamado a cada arquivo salvo. Lança se algo falhar.
export async function enviarAoDrive(arquivos, aoEnviar) {
  const drive = await api();
  if (!drive || !arquivos.length) return;
  const pasta = await idDaPasta(drive);
  for (const a of arquivos) {
    const { data } = await drive.files.create({
      requestBody: { name: a.nome, parents: [pasta] },
      media: { mimeType: a.tipo, body: Readable.from(a.ler()) },
      fields: "id",
    });
    aoEnviar(a, data.id);
  }
}
