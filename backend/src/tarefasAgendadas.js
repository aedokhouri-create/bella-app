// Rotinas automáticas da Bella: backup semanal por e-mail e lembrete diário.
// Roda dentro do próprio processo do servidor (precisa ficar sempre rodando —
// no Render, o plano Starter não dorme, então funciona certinho).
import cron from "node-cron";
import fs from "node:fs";
import path from "node:path";
import { enviarEmail } from "./email.js";
import { enviarPush, pushAtivo } from "./push.js";
import { listarTarefas, listarContas, documentosComValidade, avancarTarefasRecorrentes, apagarTarefasConcluidasAntigas } from "./db.js";
import { listarCirurgiasDoDia } from "./cmot.js";
import { listarContasJatai } from "./jatai.js";
import { listarCompromissos } from "./agendaGoogle.js";
import { contasParaAvisar, gerarContasFixas } from "./financas.js";
import { sincronizarFixa } from "./calendarioSync.js";
import { enviarLembretes } from "./lembretes.js";
import { copiarArquivosParaNuvem, copiarArquivosParaDrive } from "./relatorios.js";
import { sincronizarPendentes } from "./calendarioSync.js";
import { gerarCopiaDoBanco, caberNoEmail, apagarCopia, backupParaNuvem, nuvemAtiva, consolidarBanco, registrarBackupEmail } from "./backupBanco.js";

const DATA_DIR = process.env.DATA_DIR || "./data";
const DB_PATH = path.join(DATA_DIR, "nina.db");
const EMAIL_DESTINO = process.env.CMOT_EMAIL || "aedokhouri@hotmail.com";
const FUSO = "America/Bahia";

async function rodarBackupSemanal() {
  if (!fs.existsSync(DB_PATH)) return;
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: FUSO });
  let copia;
  try {
    copia = await gerarCopiaDoBanco();
    const completa = caberNoEmail(copia);
    await enviarEmail({
      para: EMAIL_DESTINO,
      assunto: `Backup semanal da Bella — ${hoje}`,
      texto:
        "Segue em anexo o backup do banco de dados da Bella (tarefas, contas, contatos, " +
        "cofre criptografado, memórias). Guarde este e-mail — é sua cópia de segurança " +
        "semanal automática." +
        (completa ? "" : "\n\nOs arquivos anexados ao cofre (fotos e PDFs) são grandes demais para e-mail e não estão nesta cópia. Eles estão na cópia diária do Backblaze."),
      anexos: [{ filename: `bella-backup-${hoje.replace(/\//g, "-")}.db`, path: copia }],
    });
    registrarBackupEmail();
    console.log(`[agendado] Backup semanal enviado para ${EMAIL_DESTINO}`);
  } catch (err) {
    registrarBackupEmail(err.message);
    console.error("[agendado] Erro ao enviar backup semanal:", err.message);
  } finally {
    if (copia) apagarCopia(copia);
  }
}

export function isoDeHoje() {
  const agora = new Date();
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).formatToParts(agora);
  const mapa = Object.fromEntries(partes.map((p) => [p.type, p.value]));
  return `${mapa.year}-${mapa.month}-${mapa.day}`;
}

function somarDias(iso, dias) {
  const [a, m, d] = iso.split("-").map(Number);
  const data = new Date(Date.UTC(a, m - 1, d));
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

async function rodarLembreteDiario() {
  const hoje = isoDeHoje();
  const daquiA3Dias = somarDias(hoje, 3);

  const tarefas = listarTarefas().filter((t) => t.status !== "concluida" && t.data === hoje);
  const contas = contasParaAvisar(hoje); // inclui as atrasadas: aparecem todo dia até ele marcar como paga
  const documentos = documentosComValidade()
    .map((d) => ({ ...d, faltam: Math.round((Date.parse(d.validade) - Date.parse(hoje)) / 864e5) }))
    .filter((d) => [60, 30, 15, 7, 3, 1, 0].includes(d.faltam));
  // Melhor esforço: se o CMOT estiver fora do ar ou mal configurado, segue sem a agenda cirúrgica.
  const cirurgias = await listarCirurgiasDoDia(hoje).catch((err) => {
    console.warn("[agendado] não consegui buscar cirurgias do CMOT:", err.message);
    return [];
  });

  // Inclui as atrasadas: conta vencida continua aparecendo até ser paga no Jataí.
  const contasJatai = await listarContasJatai(daquiA3Dias).catch((err) => {
    console.warn("[agendado] não consegui buscar contas do Jataí:", err.message);
    return [];
  });

  let semGoogle = null; // se o Google falhar, o resumo diz: silêncio pareceria dia livre
  const compromissos = await listarCompromissos(hoje, hoje).catch((err) => {
    semGoogle = err.message;
    return [];
  });

  if (!tarefas.length && !contas.length && !cirurgias.length && !contasJatai.length && !compromissos.length && !documentos.length && !semGoogle) return; // nada pra avisar hoje

  const linhas = [`Bom dia, Aedo! Resumo de ${hoje.split("-").reverse().join("/")}:`, ""];
  if (cirurgias.length) {
    linhas.push("Cirurgias de hoje (CMOT):");
    for (const c of cirurgias) {
      linhas.push(
        `- ${c.horario || "sem horário"} · ${c.paciente} — ${c.procedimento} — ${c.hospital}${c.tipo === "URGENCIA" ? " — URGÊNCIA" : ""}`
      );
    }
    linhas.push("");
  }
  if (compromissos.length) {
    linhas.push("Compromissos de hoje (Google Agenda):");
    for (const e of compromissos) linhas.push(`- ${e.hora || "dia inteiro"} · ${e.titulo}${e.local ? ` — ${e.local}` : ""}`);
    linhas.push("");
  }
  if (semGoogle) linhas.push(`Atenção: ${semGoogle}`, "");
  if (tarefas.length) {
    linhas.push("Tarefas de hoje:");
    for (const t of tarefas) linhas.push(`- ${t.titulo}${t.hora ? ` (${t.hora})` : ""}`);
    linhas.push("");
  }
  if (contas.length) {
    linhas.push("Contas para pagar:");
    for (const c of contas) {
      const venc = c.vencimento.split("-").reverse().join("/");
      linhas.push(`- ${c.titulo}${c.valor != null ? ` — R$ ${Number(c.valor).toFixed(2)}` : ""} (${c.vencimento < hoje ? "venceu" : "vence"} ${venc})`);
    }
  }
  if (documentos.length) {
    linhas.push("", "Documentos perto de vencer:");
    for (const d of documentos) linhas.push(`- ${d.tipo_doc} (${d.faltam ? `faltam ${d.faltam} dia${d.faltam > 1 ? "s" : ""}` : "vence hoje"})`);
  }

  if (contasJatai.length) {
    linhas.push("", "Fazenda Jataí, contas a pagar:");
    for (const c of contasJatai) {
      const venc = c.vencimento.split("-").reverse().join("/");
      const valor = c.valor != null ? ` — R$ ${Number(c.valor).toFixed(2)}` : "";
      linhas.push(`- ${c.titulo}${valor} (${c.vencimento < hoje ? "venceu" : "vence"} ${venc})`);
    }
  }

  const totalItens = tarefas.length + contas.length + cirurgias.length + contasJatai.length + documentos.length + compromissos.length;

  if (process.env.BACKUP_EMAIL_USER && process.env.BACKUP_EMAIL_PASS) {
    try {
      await enviarEmail({
        para: EMAIL_DESTINO,
        assunto: `Bella — resumo do dia (${totalItens} itens)`,
        texto: linhas.join("\n"),
      });
      console.log(`[agendado] Lembrete diário enviado por e-mail para ${EMAIL_DESTINO}`);
    } catch (err) {
      console.error("[agendado] Erro ao enviar lembrete diário por e-mail:", err.message);
    }
  }

  if (pushAtivo()) {
    const partes = [];
    if (cirurgias.length) partes.push(`${cirurgias.length} cirurgia(s)`);
    for (const e of compromissos.slice(0, 3)) partes.push(`${e.hora ? `${e.hora} ` : ""}${e.titulo}`);
    if (compromissos.length > 3) partes.push(`e mais ${compromissos.length - 3} compromisso(s)`);
    if (tarefas.length) partes.push(`${tarefas.length} tarefa(s)`);
    for (const c of contas.slice(0, 3)) partes.push(`pagar ${c.titulo} (${c.vencimento < hoje ? "atrasada" : c.vencimento === hoje ? "hoje" : c.vencimento.split("-").reverse().slice(0, 2).join("/")})`);
    if (contas.length > 3) partes.push(`e mais ${contas.length - 3} conta(s)`);
    for (const d of documentos) partes.push(`${d.tipo_doc} ${d.faltam ? `vence em ${d.faltam} dia${d.faltam > 1 ? "s" : ""}` : "vence hoje"}`);
    if (contasJatai.length) partes.push(`${contasJatai.length} conta(s) do Jataí`);
    if (semGoogle) partes.push(semGoogle);
    await enviarPush({ titulo: "Bella — resumo do dia", corpo: partes.join(" · "), url: "/" });
    console.log("[agendado] Lembrete diário enviado por notificação push.");
  }
}

// Às 19h, avisa no celular o que há amanhã (só notificação, sem e-mail).
async function rodarAvisoAmanha() {
  const amanha = somarDias(isoDeHoje(), 1);
  const tarefas = listarTarefas().filter((t) => t.status !== "concluida" && t.data === amanha);
  const cirurgias = await listarCirurgiasDoDia(amanha).catch(() => []);
  const compromissos = await listarCompromissos(amanha, amanha).catch((err) => [{ titulo: err.message }]);
  const itens = [
    ...[
      ...cirurgias.map((c) => [c.horario, `${c.horario || "Sem horário"} cirurgia: ${c.procedimento}`]),
      ...compromissos.map((e) => [e.hora, `${e.hora ? `${e.hora} ` : ""}${e.titulo}`]),
      ...tarefas.map((t) => [t.hora, `${t.hora ? `${t.hora} ` : ""}${t.titulo}`]),
    ].sort((a, b) => (a[0] || "99").localeCompare(b[0] || "99")).map(([, texto]) => texto),
    ...listarContas().filter((c) => c.status !== "pago" && c.vencimento === amanha).map((c) => `Vence amanhã: ${c.titulo}`),
  ];
  if (!itens.length) return;
  const resto = itens.length - 4;
  await enviarPush({
    titulo: "Amanhã na sua agenda",
    corpo: itens.slice(0, 4).join("\n") + (resto > 0 ? `\ne mais ${resto}` : ""),
    url: "/?aba=tarefas",
  });
}

export function iniciarTarefasAgendadas() {
  // Roda sempre (não depende de e-mail/push configurados) — sem isso, tarefas
  // marcadas como recorrentes ficariam paradas no mês em que foram criadas, e
  // tarefas concluídas antigas ficariam acumulando pra sempre.
  function manutencaoDiaria() {
    consolidarBanco();
    avancarTarefasRecorrentes(isoDeHoje());
    sincronizarFixa({ novas: gerarContasFixas(isoDeHoje()), mudadas: [], removidas: [] });
    apagarTarefasConcluidasAntigas(isoDeHoje());
    sincronizarPendentes(isoDeHoje());
    copiarArquivosParaNuvem();
    copiarArquivosParaDrive();
  }
  manutencaoDiaria();
  cron.schedule("5 0 * * *", manutencaoDiaria, { timezone: FUSO });

  // Backup diário no Backblaze às 3h, e uma vez 1 minuto depois de subir (deploy).
  if (nuvemAtiva()) {
    cron.schedule("0 3 * * *", backupParaNuvem, { timezone: FUSO });
    setTimeout(backupParaNuvem, 60_000);
  } else {
    console.log("[agendado] B2_* não configurados — backup diário na nuvem desativado.");
  }

  const emailAtivo = process.env.BACKUP_EMAIL_USER && process.env.BACKUP_EMAIL_PASS;

  if (emailAtivo) {
    // Toda segunda-feira às 8h (Bahia) — só faz sentido por e-mail (anexa o banco inteiro).
    cron.schedule("0 8 * * 1", rodarBackupSemanal, { timezone: FUSO });
  } else {
    console.log("[agendado] BACKUP_EMAIL_USER/PASS não configurados — backup semanal desativado.");
  }

  if (pushAtivo()) {
    cron.schedule("* * * * *", () => enviarLembretes(), { timezone: FUSO });
    cron.schedule("0 19 * * *", rodarAvisoAmanha, { timezone: FUSO });
  }

  if (emailAtivo || pushAtivo()) {
    // Todo dia às 7h (Bahia) — manda por e-mail e/ou push, o que estiver configurado.
    cron.schedule("0 7 * * *", rodarLembreteDiario, { timezone: FUSO });
    console.log(`[agendado] Lembrete diário (7h) programado. E-mail: ${emailAtivo ? "sim" : "não"}. Push: ${pushAtivo() ? "sim" : "não"}.`);
  } else {
    console.log("[agendado] Nenhum canal (e-mail/push) configurado — lembrete diário desativado.");
  }
}

// Exportadas para teste manual/debug — não chamadas automaticamente.
export { rodarBackupSemanal, rodarLembreteDiario, rodarAvisoAmanha };
