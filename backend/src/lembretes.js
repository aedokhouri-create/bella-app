// Lembretes na hora: a cada minuto, avisa no celular as tarefas cuja hora chegou.
import { listarTarefas, marcarLembreteEnviado } from "./db.js";
import { enviarPush } from "./push.js";

export const LEMBRETE_PADRAO = 15; // minutos antes, quando a tarefa tem hora e nada foi escolhido
const TOLERANCIA_MS = 60 * 60 * 1000; // se o servidor estava reiniciando, ainda avisa por até 1 hora

// Salvador não tem horário de verão: sempre UTC-3.
const instante = (t) => Date.parse(`${t.data}T${t.hora.padStart(5, "0")}:00-03:00`);
// Muda quando a data, a hora ou a antecedência mudam: tarefa adiada avisa de novo.
const marca = (t) => `${t.data} ${t.hora} ${t.lembrete_min ?? LEMBRETE_PADRAO}`;

export function tarefasParaLembrar(tarefas, agora = Date.now()) {
  return tarefas.filter((t) => {
    if (t.status === "concluida" || !t.data || !t.hora || t.lembrete_min === -1) return false;
    if (t.lembrete_enviado === marca(t)) return false;
    const quando = instante(t) - (t.lembrete_min ?? LEMBRETE_PADRAO) * 60000;
    return agora >= quando && agora < instante(t) + TOLERANCIA_MS;
  });
}

let rodando = false;
export async function enviarLembretes(agora = Date.now()) {
  if (rodando) return;
  rodando = true;
  try {
    for (const t of tarefasParaLembrar(listarTarefas(), agora)) {
      const enviados = await enviarPush({
        titulo: t.titulo,
        corpo: `${agora < instante(t) ? "Hoje às" : "Era às"} ${t.hora}${t.descricao ? ` — ${t.descricao}` : ""}`
          .replace(/^Hoje às/, new Date(agora - 3 * 3600e3).toISOString().slice(0, 10) === t.data ? "Hoje às" : `${t.data.split("-").reverse().slice(0, 2).join("/")} às`),
        url: "/?aba=tarefas",
      });
      // Só marca como avisado se algum aparelho recebeu.
      if (enviados) marcarLembreteEnviado(t.id, marca(t));
    }
  } catch (erro) {
    console.error("[lembretes]", erro.message);
  } finally {
    rodando = false;
  }
}
