// A imagem da Bella. Enquanto ela fala, o vídeo aparece por cima da foto.
// No cumprimento o vídeo toca com o próprio som (voz e boca gravadas juntas);
// nas respostas ele vai mudo, porque quem fala é a voz do Google.
import { useEffect, useRef, useState } from "react";
import { registrarVideo } from "./voz.js";

const FIM_DA_FALA = 8.9; // depois disso, no vídeo, ela só sorri

export default function BellaViva({ visual, falando }) {
  const ref = useRef(null);
  const [tocando, setTocando] = useState(false);

  useEffect(() => registrarVideo(ref.current), []);

  useEffect(() => {
    const v = ref.current;
    if (!falando) {
      v.pause();
      setTocando(false);
    } else if (v.paused) {
      v.muted = true;
      v.currentTime = 0;
      v.play().catch(() => {}); // economia de bateria do iPhone: fica a foto
    }
  }, [falando, visual.video]);

  return (
    <>
      <img src={visual.capa} style={{ objectPosition: visual.posicao }} alt="Bella" />
      <video
        ref={ref}
        className={tocando ? "tocando" : ""}
        src={visual.video}
        style={{ objectPosition: visual.posicao }}
        playsInline
        preload="auto"
        aria-hidden="true"
        onPlaying={() => setTocando(true)}
        onTimeUpdate={(e) => {
          if (e.target.muted && e.target.currentTime > FIM_DA_FALA) e.target.currentTime = 0;
        }}
      />
    </>
  );
}
