import { useState } from "react";
import { criarTarefa, atualizarTarefa, apagarTarefa } from "./api.js";

const LEMBRETES = [["0", "Na hora"], ["15", "15 minutos antes"], ["30", "30 minutos antes"], ["60", "1 hora antes"], ["120", "2 horas antes"], ["1440", "1 dia antes"], ["-1", "Não avisar"]];

// Janela única para criar e editar tarefa, usada no calendário e na lista.
export default function FormTarefa({ tarefa, data, fechar, aoSalvar }) {
  const [f, setF] = useState({
    titulo: tarefa?.titulo || "",
    data: tarefa?.data || data || "",
    hora: tarefa?.hora || "",
    lembrete: String(tarefa?.lembrete_min ?? 15),
    recorrencia: tarefa?.recorrencia || "",
    prioridade: tarefa?.prioridade || "media",
    descricao: tarefa?.descricao || "",
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const campo = (c) => ({ value: f[c], onChange: (e) => setF({ ...f, [c]: e.target.value }) });

  async function rodar(fn, mensagem) {
    setSalvando(true);
    setErro("");
    try {
      await fn();
      await aoSalvar();
      fechar();
    } catch {
      setErro(mensagem);
      setSalvando(false);
    }
  }

  function salvar(e) {
    e.preventDefault();
    if (f.hora && !f.data) return setErro("Escolha também o dia.");
    const campos = {
      titulo: f.titulo.trim(), data: f.data || null, hora: f.hora || null, lembrete_min: Number(f.lembrete),
      recorrencia: f.recorrencia || null, prioridade: f.prioridade, descricao: f.descricao.trim() || null,
    };
    // O texto continua na tela se falhar: nada do que foi digitado se perde.
    rodar(() => (tarefa ? atualizarTarefa(tarefa.id, campos) : criarTarefa(campos)), "Não consegui salvar. Confira a internet e toque em Salvar de novo.");
  }

  return (
    <div className="modal-fundo" style={{ zIndex: 60 }} onClick={() => !salvando && fechar()}>
      <form className="modal-backup rel-modal" onClick={(e) => e.stopPropagation()} onSubmit={salvar}>
        <div className="modal-topo"><strong>{tarefa ? "Editar tarefa" : "Nova tarefa"}</strong><button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button></div>
        <label className="campo">O que fazer<input {...campo("titulo")} autoFocus required /></label>
        <div className="linha-conta">
          <label className="campo">Dia<input type="date" {...campo("data")} /></label>
          <label className="campo">Hora<input type="time" {...campo("hora")} /></label>
        </div>
        {f.hora && (
          <label className="campo">Lembrar
            <select {...campo("lembrete")}>
              {(LEMBRETES.some(([v]) => v === f.lembrete) ? LEMBRETES : [[f.lembrete, `${f.lembrete} minutos antes`], ...LEMBRETES]).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </label>
        )}
        <div className="linha-conta">
          <label className="campo">Repetir
            <select {...campo("recorrencia")}><option value="">Não repete</option><option value="semanal">Toda semana</option><option value="mensal">Todo mês</option></select>
          </label>
          <label className="campo">Prioridade
            <select {...campo("prioridade")}><option value="baixa">Baixa</option><option value="media">Média</option><option value="alta">Alta</option></select>
          </label>
        </div>
        <label className="campo">Observação<textarea rows={2} {...campo("descricao")} /></label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button type="submit" className="btn-principal" disabled={!f.titulo.trim() || salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
        {tarefa && (
          <div className="rel-rodape"><span />
            <button type="button" className="perigo" onClick={() => confirm(`Apagar "${tarefa.titulo}"?`) && rodar(() => apagarTarefa(tarefa.id), "Não consegui apagar. Tente de novo.")}>Apagar</button>
          </div>
        )}
      </form>
    </div>
  );
}
