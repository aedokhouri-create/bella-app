// Ponte entre tarefas/contas do banco e os calendários externos (Apple + Google).
// Sempre "melhor esforço": nunca atrasa nem quebra a resposta da API se a sincronização falhar.
import {
  listarTarefas,
  listarContas,
  buscarTarefa,
  buscarConta,
  salvarSyncAppleTarefa,
  salvarSyncAppleConta,
  salvarSyncGoogleTarefa,
  salvarSyncGoogleConta,
} from "./db.js";
import { sincronizarEvento as sincronizarEventoApple, apagarEvento as apagarEventoApple, appleAtivo } from "./appleCalendar.js";
import { sincronizarEvento as sincronizarEventoGoogle, apagarEvento as apagarEventoGoogle, googleConectado } from "./googleCalendar.js";

export function sincronizarTarefaApple(tarefa) {
  if (!tarefa) return;
  if (!tarefa.data) {
    if (tarefa.cal_apple_url) removerTarefaApple(tarefa);
    return;
  }
  return sincronizarEventoApple({
    uidExistente: tarefa.cal_apple_uid,
    urlExistente: tarefa.cal_apple_url,
    lembrete: tarefa.lembrete_min,
    titulo: tarefa.titulo,
    descricao: tarefa.descricao,
    data: tarefa.data,
    hora: tarefa.hora,
  }).then((res) => {
    if (res) salvarSyncAppleTarefa(tarefa.id, res.uid, res.url);
    return !!res;
  });
}

export function removerTarefaApple(tarefa) {
  if (tarefa?.cal_apple_url) apagarEventoApple(tarefa.cal_apple_url);
}

export function sincronizarContaApple(conta) {
  if (!conta) return;
  if (!conta.vencimento) {
    if (conta.cal_apple_url) removerContaApple(conta);
    return;
  }
  const valorTexto = conta.valor != null ? ` — R$ ${Number(conta.valor).toFixed(2)}` : "";
  return sincronizarEventoApple({
    uidExistente: conta.cal_apple_uid,
    urlExistente: conta.cal_apple_url,
    titulo: `💰 ${conta.titulo}${valorTexto}`,
    descricao: "Conta a pagar (Bella)",
    data: conta.vencimento,
    hora: null,
  }).then((res) => {
    if (res) salvarSyncAppleConta(conta.id, res.uid, res.url);
    return !!res;
  });
}

export function removerContaApple(conta) {
  if (conta?.cal_apple_url) apagarEventoApple(conta.cal_apple_url);
}

export function sincronizarTarefaGoogle(tarefa) {
  if (!tarefa) return;
  if (!tarefa.data) {
    if (tarefa.cal_google_id) removerTarefaGoogle(tarefa);
    return;
  }
  return sincronizarEventoGoogle({
    idExistente: tarefa.cal_google_id,
    titulo: tarefa.titulo,
    descricao: tarefa.descricao,
    data: tarefa.data,
    hora: tarefa.hora,
  }).then((id) => {
    if (id) salvarSyncGoogleTarefa(tarefa.id, id);
    return !!id;
  });
}

export function removerTarefaGoogle(tarefa) {
  if (tarefa?.cal_google_id) apagarEventoGoogle(tarefa.cal_google_id);
}

export function sincronizarContaGoogle(conta) {
  if (!conta) return;
  if (!conta.vencimento) {
    if (conta.cal_google_id) removerContaGoogle(conta);
    return;
  }
  const valorTexto = conta.valor != null ? ` — R$ ${Number(conta.valor).toFixed(2)}` : "";
  return sincronizarEventoGoogle({
    idExistente: conta.cal_google_id,
    titulo: `💰 ${conta.titulo}${valorTexto}`,
    descricao: "Conta a pagar (Bella)",
    data: conta.vencimento,
    hora: null,
  }).then((id) => {
    if (id) salvarSyncGoogleConta(conta.id, id);
    return !!id;
  });
}

export function removerContaGoogle(conta) {
  if (conta?.cal_google_id) apagarEventoGoogle(conta.cal_google_id);
}

// Leva para o calendário o que já estava cadastrado antes de ele ser ligado:
// tarefas e contas em aberto, de hoje em diante, que ainda não têm evento.
// Vai uma por vez e para na primeira falha (ex.: senha da Apple errada), para
// não insistir no serviço deles — tenta de novo no próximo início ou madrugada.
let enviando = false;
export async function sincronizarPendentes(hoje) {
  if (enviando) return;
  enviando = true;
  try {
    const tarefas = () => listarTarefas().filter((t) => t.status !== "concluida" && t.data >= hoje);
    const contas = () => listarContas().filter((c) => c.status !== "pago" && c.vencimento >= hoje);
    const destinos = [
      { nome: "Apple", ativo: appleAtivo, coluna: "cal_apple_url", tarefa: sincronizarTarefaApple, conta: sincronizarContaApple },
      { nome: "Google", ativo: googleConectado, coluna: "cal_google_id", tarefa: sincronizarTarefaGoogle, conta: sincronizarContaGoogle },
    ];
    for (const d of destinos) {
      if (!d.ativo()) continue;
      const fila = [
        ...tarefas().map((t) => ({ id: t.id, buscar: buscarTarefa, enviar: d.tarefa })),
        ...contas().map((c) => ({ id: c.id, buscar: buscarConta, enviar: d.conta })),
      ];
      let enviados = 0;
      for (const { id, buscar, enviar } of fila) {
        const item = buscar(id); // relê: pode ter sido editado, apagado ou enviado nesse meio-tempo
        if (!item || item[d.coluna]) continue;
        if (!(await enviar(item))) {
          console.warn(`[calendário ${d.nome}] envio dos itens antigos interrompido após ${enviados}.`);
          break;
        }
        enviados++;
      }
      if (enviados) console.log(`[calendário ${d.nome}] ${enviados} item(ns) antigo(s) enviados.`);
    }
  } catch (erro) {
    console.warn("[calendário] erro ao enviar itens antigos:", erro.message);
  } finally {
    enviando = false;
  }
}

// Leva para os calendários o que mudou numa conta que se repete.
export async function sincronizarFixa({ novas, mudadas, removidas }) {
  for (const c of removidas) {
    removerContaApple(c);
    removerContaGoogle(c);
  }
  for (const c of [...novas, ...mudadas]) {
    await sincronizarContaApple(c);
    await sincronizarContaGoogle(c);
  }
}
