// Deixa o app instalado sempre na versão nova. O iPhone guarda a versão antiga e, sem isto,
// só mostraria a nova na segunda vez que o app fosse aberto.
const CADA = 30 * 60 * 1000;

// Não recarrega no meio de algo: texto escrito, janela aberta, foto anexada ou a Bella trabalhando.
function livre() {
  const escrito = [...document.querySelectorAll("input, textarea")].some(
    (c) => !["checkbox", "radio", "file", "button", "submit"].includes(c.type) && c.value
  );
  return !escrito && !document.querySelector(".modal-fundo, .presenca.aberta, .capa.falando, .capa.ouvindo, [data-ocupado]");
}

export function manterAtualizado() {
  if (!("serviceWorker" in navigator)) return;
  const tinhaVersao = !!navigator.serviceWorker.controller; // na primeira instalação não há o que trocar
  let pendente = false;

  const trocar = () => {
    if (pendente && livre()) {
      pendente = false;
      window.location.reload();
    }
  };
  const procurar = () =>
    navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!tinhaVersao) return;
    pendente = true;
    trocar();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    trocar();
    procurar();
  });
  setInterval(trocar, 5000);
  setInterval(procurar, CADA);
}
