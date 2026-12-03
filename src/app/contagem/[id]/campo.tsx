"use client";

import { useEffect, useRef } from "react";

/**
 * O campo que recebe o bipe da contagem.
 *
 * Foca sozinho ao abrir e a cada redesenho — e na contagem isso importa mais
 * que em qualquer outra tela: são centenas de bipes seguidos, e o leitor de
 * código de barras é um teclado. Teclado sem foco não escreve em lugar
 * nenhum, e a pessoa conclui que o leitor quebrou no meio da rua A.
 *
 * `key` muda a cada bipe porque a página é redesenhada pelo servidor: sem
 * remontar, o React mantém o valor antigo no campo e o bipe seguinte vira
 * duas leituras concatenadas.
 */
export function CampoDoBipe() {
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    campo.current?.focus();
    campo.current?.select();
  });

  return (
    <input
      ref={campo}
      name="codigo"
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="done"
      placeholder="bipe a peça"
      aria-label="Bipe cada peça. Uma peça, um bipe."
      className="min-w-0 flex-1 rounded-lg border-2 border-tinta bg-superficie px-3 py-[9px] font-mono text-[15px]"
    />
  );
}
