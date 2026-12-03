"use client";

import { useState } from "react";

/** A chave de liga/desliga da Lexos, sobre um checkbox de verdade (vai no formulário). */
export function Chave({
  nome,
  rotulo,
  ligada,
  travada,
  pedeMotivo,
}: {
  nome: string;
  rotulo: string;
  ligada: boolean;
  travada?: boolean;
  /** Ao desligar, abre o campo do motivo (a pausa da entrada de pedidos). */
  pedeMotivo?: boolean;
}) {
  const [on, setOn] = useState(ligada);
  return (
    <div>
      <label className={`inline-flex items-center gap-[9px] text-[13px] ${travada ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
        <input type="checkbox" name={nome} checked={on} disabled={travada} onChange={(e) => setOn(e.target.checked)} className="peer sr-only" />
        <span
          aria-hidden
          className={`relative h-[18px] w-8 flex-none rounded-full transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-tinta ${on ? "bg-tinta" : "bg-linha"}`}
        >
          <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all ${on ? "left-4" : "left-[2px]"}`} />
        </span>
        {rotulo}
      </label>
      {pedeMotivo && !on && ligada && (
        <input
          name="motivo"
          placeholder="motivo da pausa"
          className="mt-2 block w-full max-w-[340px] rounded-[7px] border border-linha bg-superficie px-[11px] py-2 text-[13px] outline-none focus:border-tinta"
        />
      )}
    </div>
  );
}
