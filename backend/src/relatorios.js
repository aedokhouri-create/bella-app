// Relatórios médicos: o controle (a antiga planilha "Índice de relatórios") e os
// arquivos de cada um. Os dados ficam no banco; os arquivos, no disco /data, com
// uma cópia no Backblaze.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import db from "./db.js";
import { nuvemAtiva, enviarArquivoNuvem } from "./backupBanco.js";
import { driveAutorizado } from "./googleCalendar.js";
import { enviarAoDrive, registrarErroDrive } from "./googleDrive.js";

const DIR = path.join(process.env.DATA_DIR || "./data", "relatorios");
fs.mkdirSync(DIR, { recursive: true });

export const SITUACOES = [
  "Rascunho",
  "Pendente (ação nossa)",
  "A confirmar",
  "Aguardando resposta",
  "Enviado",
  "Entregue",
  "Autorizado / concluído",
  "Negado / encerrado",
  "Cancelado",
  "Arquivado",
];
export const PARA_RESOLVER = ["Rascunho", "Pendente (ação nossa)", "A confirmar"];

// Tipos de arquivo aceitos. O tipo sai da extensão, nunca do que o aparelho informa.
export const TIPOS_ARQUIVO = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
};

db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS relatorios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT,                  -- YYYY-MM-DD
    paciente TEXT NOT NULL,
    convenio TEXT,
    tipo TEXT,
    assunto TEXT,
    medico TEXT,
    enviado_para TEXT,
    situacao TEXT NOT NULL DEFAULT 'Rascunho',
    proximo_passo TEXT,
    local_arquivo TEXT,         -- onde estava antes de vir para a Bella
    criado_em TEXT DEFAULT (datetime('now')),
    atualizado_em TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS relatorio_arquivos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    relatorio_id INTEGER NOT NULL REFERENCES relatorios(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    arquivo TEXT NOT NULL,      -- nome sorteado dentro de /data/relatorios
    tamanho INTEGER,
    na_nuvem INTEGER DEFAULT 0,
    criado_em TEXT DEFAULT (datetime('now'))
  );
`);

if (!db.prepare("PRAGMA table_info(relatorio_arquivos)").all().some((c) => c.name === "drive_id")) {
  db.exec("ALTER TABLE relatorio_arquivos ADD COLUMN drive_id TEXT");
}

const CAMPOS = ["data", "paciente", "convenio", "tipo", "assunto", "medico", "enviado_para", "situacao", "proximo_passo", "local_arquivo"];

function limpar(dados) {
  const r = {};
  for (const c of CAMPOS) if (c in (dados || {})) r[c] = String(dados[c] ?? "").trim() || null;
  if (r.data && !/^\d{4}-\d{2}-\d{2}$/.test(r.data)) r.data = null;
  if ("situacao" in r && !r.situacao) delete r.situacao;
  return r;
}

const arquivosDe = (id) =>
  db.prepare("SELECT id, nome, tamanho, criado_em FROM relatorio_arquivos WHERE relatorio_id = ? ORDER BY id DESC").all(id);

export function buscarRelatorio(id) {
  const r = db.prepare("SELECT * FROM relatorios WHERE id = ?").get(id);
  return r ? { ...r, arquivos: arquivosDe(id) } : null;
}

export function listarRelatorios() {
  const porRelatorio = {};
  for (const a of db.prepare("SELECT id, relatorio_id, nome, tamanho, criado_em FROM relatorio_arquivos ORDER BY id DESC").all()) {
    (porRelatorio[a.relatorio_id] ||= []).push(a);
  }
  return db
    .prepare("SELECT * FROM relatorios ORDER BY data IS NULL, data DESC, id DESC")
    .all()
    .map((r) => ({ ...r, arquivos: porRelatorio[r.id] || [] }));
}

export function criarRelatorio(dados) {
  const r = limpar(dados);
  if (!r.paciente) throw new Error("O nome do paciente é obrigatório.");
  r.situacao ||= "Rascunho";
  const cols = Object.keys(r);
  const info = db.prepare(`INSERT INTO relatorios (${cols.join(", ")}) VALUES (${cols.map((c) => `@${c}`).join(", ")})`).run(r);
  return buscarRelatorio(info.lastInsertRowid);
}

export function atualizarRelatorio(id, dados) {
  const r = limpar(dados);
  if ("paciente" in r && !r.paciente) throw new Error("O nome do paciente é obrigatório.");
  const cols = Object.keys(r);
  if (cols.length) {
    db.prepare(`UPDATE relatorios SET ${cols.map((c) => `${c} = @${c}`).join(", ")}, atualizado_em = datetime('now') WHERE id = @id`).run({ ...r, id });
  }
  return buscarRelatorio(id);
}

// Traz as linhas da planilha. Pode repetir a importação: linha igual é pulada.
export const importarRelatorios = db.transaction((linhas) => {
  const chave = (r) => [r.data, r.paciente, r.tipo, r.assunto].map((v) => String(v || "").toLowerCase()).join("|");
  const existentes = new Set(listarRelatorios().map(chave));
  let importados = 0;
  let repetidos = 0;
  for (const linha of linhas) {
    const r = limpar(linha);
    if (!r.paciente) continue;
    if (existentes.has(chave(r))) {
      repetidos++;
      continue;
    }
    criarRelatorio({ ...r, situacao: r.situacao || "A confirmar" });
    existentes.add(chave(r));
    importados++;
  }
  return { importados, repetidos };
});

const extensaoDe = (nome) => path.extname(String(nome || "")).slice(1).toLowerCase();

export function guardarArquivo(relatorioId, nome, buffer) {
  const ext = extensaoDe(nome);
  if (!TIPOS_ARQUIVO[ext]) throw new Error("Só aceito PDF, Word, PowerPoint ou foto.");
  if (!buffer?.length) throw new Error("O arquivo está vazio.");
  if (!db.prepare("SELECT 1 FROM relatorios WHERE id = ?").get(relatorioId)) throw new Error("Relatório não encontrado.");
  const arquivo = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(DIR, arquivo), buffer);
  const info = db
    .prepare("INSERT INTO relatorio_arquivos (relatorio_id, nome, arquivo, tamanho) VALUES (?, ?, ?, ?)")
    .run(relatorioId, path.basename(String(nome)).slice(0, 180), arquivo, buffer.length);
  copiarArquivosParaNuvem();
  copiarArquivosParaDrive();
  return db.prepare("SELECT id, nome, tamanho, criado_em FROM relatorio_arquivos WHERE id = ?").get(info.lastInsertRowid);
}

export function localizarArquivo(id) {
  const a = db.prepare("SELECT * FROM relatorio_arquivos WHERE id = ?").get(id);
  if (!a) return null;
  const caminho = path.join(DIR, a.arquivo);
  return fs.existsSync(caminho) ? { nome: a.nome, caminho, tipo: TIPOS_ARQUIVO[extensaoDe(a.arquivo)] } : null;
}

export function apagarArquivo(id) {
  const a = db.prepare("SELECT arquivo FROM relatorio_arquivos WHERE id = ?").get(id);
  if (!a) return;
  db.prepare("DELETE FROM relatorio_arquivos WHERE id = ?").run(id);
  fs.rmSync(path.join(DIR, a.arquivo), { force: true });
}

export function apagarRelatorio(id) {
  for (const a of arquivosDe(id)) apagarArquivo(a.id);
  db.prepare("DELETE FROM relatorios WHERE id = ?").run(id);
}

// Envia ao Backblaze o que ainda não tem cópia. Roda a cada arquivo novo e toda
// madrugada, então uma falha de internet é recuperada sozinha.
let copiando = false;
let copiarDeNovo = false;
export async function copiarArquivosParaNuvem() {
  if (!nuvemAtiva()) return;
  if (copiando) {
    copiarDeNovo = true;
    return;
  }
  copiando = true;
  try {
    do {
      copiarDeNovo = false;
      for (const a of db.prepare("SELECT id, arquivo FROM relatorio_arquivos WHERE na_nuvem = 0").all()) {
        const caminho = path.join(DIR, a.arquivo);
        if (!fs.existsSync(caminho)) continue;
        await enviarArquivoNuvem(`bella/relatorios/${a.arquivo}`, fs.readFileSync(caminho), TIPOS_ARQUIVO[extensaoDe(a.arquivo)]);
        db.prepare("UPDATE relatorio_arquivos SET na_nuvem = 1 WHERE id = ?").run(a.id);
      }
    } while (copiarDeNovo);
  } catch (erro) {
    console.error("[relatórios] cópia para a nuvem falhou:", erro.message);
  } finally {
    copiando = false;
  }
}

export const faltamNoDrive = () => db.prepare("SELECT COUNT(*) n FROM relatorio_arquivos WHERE drive_id IS NULL").get().n;

// Salva no Google Drive o que ainda não está lá. Roda a cada arquivo novo, ao
// conectar o Google e toda madrugada. Apagar na Bella não apaga a cópia do Drive.
let noDrive = false;
let driveDeNovo = false;
export async function copiarArquivosParaDrive() {
  if (!driveAutorizado()) return;
  if (noDrive) {
    driveDeNovo = true;
    return;
  }
  noDrive = true;
  try {
    do {
      driveDeNovo = false;
      const lista = db
        .prepare("SELECT a.id, a.nome, a.arquivo, r.paciente FROM relatorio_arquivos a JOIN relatorios r ON r.id = a.relatorio_id WHERE a.drive_id IS NULL ORDER BY a.id")
        .all()
        .filter((a) => fs.existsSync(path.join(DIR, a.arquivo)))
        .map((a) => ({
          id: a.id,
          nome: a.nome.toLowerCase().includes(a.paciente.toLowerCase()) ? a.nome : `${a.paciente} – ${a.nome}`,
          tipo: TIPOS_ARQUIVO[extensaoDe(a.arquivo)],
          ler: () => fs.readFileSync(path.join(DIR, a.arquivo)),
        }));
      await enviarAoDrive(lista, (a, driveId) => db.prepare("UPDATE relatorio_arquivos SET drive_id = ? WHERE id = ?").run(driveId, a.id));
    } while (driveDeNovo);
    registrarErroDrive("");
  } catch (erro) {
    console.error("[relatórios] cópia para o Google Drive falhou:", erro.message);
    registrarErroDrive(/invalid_grant/.test(erro.message) ? "A autorização do Google venceu. Conecte de novo." : "A última cópia falhou. A Bella tenta de novo no próximo arquivo e toda madrugada.");
  } finally {
    noDrive = false;
  }
}
