"use client";

import { useState } from "react";
import type { AtributoML, GrupoAtributo } from "./ml";
import { AREA, CURTA, ENTRADA, FAIXA_ATENCAO, FAIXA_INFO, LIN, MONO, OB, ROT } from "./estilo";

export type Valor = { valor_id: string | null; valor_nome: string; unidade: string | null; nao_se_aplica: boolean };
export type EstadoFicha =
  | { tipo: "sem_categoria" }
  | { tipo: "carregando" }
  | { tipo: "erro"; erro: string }
  | { tipo: "ok"; atributos: AtributoML[] };

export const GRUPOS: [GrupoAtributo, string, string][] = [
  ["obrigatorio", "Obrigatórios", "sem eles o ML recusa o anúncio"],
  ["condicional", "Código de barras", "o EAN; se o produto não tiver, o motivo"],
  ["principal", "Principais características", ""],
  ["secundario", "Características secundárias", "não aparecem para o comprador, mas o ML usa"],
];

/**
 * A Ficha técnica: a lista é do Mercado Livre, lida da categoria do produto.
 * Trocou a categoria, a lista é lida de novo; o valor de um atributo que
 * existe nas duas categorias continua, porque é guardado pelo id do ML.
 */
export function FichaTecnica({
  categoria,
  estado,
  valores,
  mudar,
  novos,
  aviso,
  podeMexer,
}: {
  categoria: { id: string | null; caminho: string[] };
  estado: EstadoFicha;
  valores: Record<string, Valor>;
  mudar: (id: string, v: Valor) => void;
  novos: Set<string>;
  aviso: string | null;
  podeMexer: boolean;
}) {
  const [canal, setCanal] = useState<"ml" | "shopee">("ml");
  const seus = estado.tipo === "ok" ? estado.atributos.filter((a) => a.grupo !== "ml") : [];
  const doML = estado.tipo === "ok" ? estado.atributos.filter((a) => a.grupo === "ml") : [];
  const temValor = (id: string) => !!valores[id] && (valores[id].nao_se_aplica || valores[id].valor_nome.trim() !== "");
  const preenchidos = seus.filter((a) => temValor(a.id)).length;
  const faltaOb = seus.filter((a) => a.grupo === "obrigatorio" && !temValor(a.id)).length;

  return (
    <>
      <div className="flex gap-[22px] border-b border-linha bg-superficie px-5 pt-[14px]">
        {(["ml", "shopee"] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCanal(c)}
            className={`flex items-center gap-[7px] border-b-2 px-[1px] pb-[10px] pt-[6px] text-[12.5px] font-semibold ${canal === c ? "border-tinta text-tinta" : "border-transparent text-suave"}`}
          >
            <Ico canal={c} /> {c === "ml" ? "Mercado Livre" : "Shopee"}
          </button>
        ))}
      </div>

      {canal === "shopee" ? (
        <div className={FAIXA_INFO}>A ficha da Shopee vem da própria Shopee, e o ZYNTRA ainda não tem conexão com a Shopee.</div>
      ) : (
        <>
          <div className="border-b border-linha bg-superficie px-5 pb-[14px] pt-4">
            <div className={`${LIN} !mb-0`}>
              <div className={ROT}>Categoria</div>
              <div className={AREA}>
                <span className="text-[13px]">
                  {categoria.id ? `${categoria.caminho.join(" > ")} · ${categoria.id}` : "Sem categoria"}
                </span>
                <span className="text-[11px] text-suave">— definida na aba Conteúdo</span>
              </div>
            </div>
            {estado.tipo === "ok" && (
              <div className="mt-[10px] flex flex-wrap gap-[14px] text-[12px] text-suave md:ml-[246px]">
                <span><b className="font-semibold text-tinta">{estado.atributos.length}</b> atributos nesta categoria</span>
                <span><b className="font-semibold text-tinta">{seus.length}</b> você preenche</span>
                <span><b className="font-semibold text-tinta">{doML.length}</b> o ML preenche sozinho</span>
                <span><b className="font-semibold text-tinta">{preenchidos}</b> de {seus.length} preenchidos</span>
                <span className={`font-semibold ${faltaOb ? "text-critico" : "text-ok"}`}>
                  {faltaOb ? `${faltaOb} obrigatório(s) faltando` : "obrigatórios completos"}
                </span>
              </div>
            )}
          </div>

          <div className={FAIXA_INFO}>
            <b>Esta lista não é do ZYNTRA, é do Mercado Livre.</b> O ZYNTRA lê do ML os atributos da categoria do produto e monta a ficha com eles. Trocou a categoria, a ficha é lida de novo. Se o ML criar um campo obrigatório novo amanhã, ele aparece aqui amanhã. Tudo o que for preenchido aqui é enviado ao ML quando o anúncio é criado.
          </div>
          {aviso && <div className={FAIXA_ATENCAO}>{aviso}</div>}

          <div className="max-w-[1180px] px-5 pb-10 pt-6">
            {estado.tipo === "sem_categoria" && <p className="text-[13px] text-suave">Escolha a categoria na aba Conteúdo para a ficha aparecer.</p>}
            {estado.tipo === "carregando" && <p className="text-[13px] text-suave">Lendo os atributos da categoria no Mercado Livre…</p>}
            {estado.tipo === "erro" && <p className="text-[13px] font-semibold text-critico">Não deu para ler a ficha no ML: {estado.erro}.</p>}
            {estado.tipo === "ok" && (
              <>
                {GRUPOS.map(([chave, titulo, exp]) => {
                  const lista = seus.filter((a) => a.grupo === chave);
                  if (!lista.length) return null;
                  return (
                    <div key={chave}>
                      <div className="mb-4 mt-[30px] flex flex-wrap items-baseline gap-[10px] first:mt-0">
                        <h2 className="m-0 text-[19px] font-normal tracking-[-0.01em] text-[#8d8a83]">{titulo}</h2>
                        <span className="font-mono text-[11.5px] text-suave">{lista.length}</span>
                        {exp && <span className="text-[11.5px] text-suave">— {exp}</span>}
                      </div>
                      {lista.map((a) => (
                        <LinhaAtributo
                          key={a.id}
                          a={a}
                          valor={valores[a.id]}
                          mudar={(v) => mudar(a.id, v)}
                          novo={novos.has(a.id)}
                          esmaece={a.id === "EMPTY_GTIN_REASON" && temValor("GTIN")}
                          podeMexer={podeMexer}
                        />
                      ))}
                    </div>
                  );
                })}
                <div className="mb-4 mt-[30px] flex flex-wrap items-baseline gap-[10px]">
                  <h2 className="m-0 text-[19px] font-normal tracking-[-0.01em] text-[#8d8a83]">O ML preenche sozinho</h2>
                  <span className="font-mono text-[11.5px] text-suave">{doML.length}</span>
                  <span className="text-[11.5px] text-suave">— somente leitura, ninguém digita</span>
                </div>
                <details className="max-w-[1000px] rounded-lg border border-linha bg-superficie">
                  <summary className="cursor-pointer px-4 py-3 text-[12.5px] text-suave">Ver os {doML.length} atributos que o próprio Mercado Livre preenche</summary>
                  <div className="flex flex-wrap gap-[6px] px-4 pb-[14px] pt-1">
                    {doML.map((a) => (
                      <span key={a.id} className="rounded-[5px] border border-linha-suave bg-fundo px-2 py-[3px] text-[11.5px] text-suave">{a.nome}</span>
                    ))}
                  </div>
                </details>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

export function Ico({ canal }: { canal: "ml" | "shopee" }) {
  return canal === "ml" ? (
    <span className="rounded-[3px] border border-[#e8d79a] bg-[#fff6d9] px-1 py-[1px] text-[9px] font-bold tracking-[0.06em] text-[#7a5c00]">ML</span>
  ) : (
    <span className="rounded-[3px] border border-[#f2cab8] bg-[#ffeee7] px-1 py-[1px] text-[9px] font-bold tracking-[0.06em] text-[#8f3310]">SH</span>
  );
}

export function LinhaAtributo({
  a,
  valor,
  mudar,
  novo,
  esmaece,
  podeMexer,
}: {
  a: AtributoML;
  valor: Valor | undefined;
  mudar: (v: Valor) => void;
  novo: boolean;
  esmaece: boolean;
  podeMexer: boolean;
}) {
  const v: Valor = valor ?? { valor_id: null, valor_nome: "", unidade: null, nao_se_aplica: false };
  const na = v.nao_se_aplica;
  const travado = !podeMexer || na;
  const lista = `lista-${a.id}`;
  const fora = !!v.valor_nome && a.valores.length > 0 && !a.multi && a.tipo !== "boolean" && !v.valor_id;

  const porNome = (nome: string) => a.valores.find((x) => x.nome.toLowerCase() === nome.trim().toLowerCase());

  let controle: React.ReactNode;
  if (a.tipo === "boolean") {
    controle = (
      <span className="inline-flex overflow-hidden rounded-[7px] border border-linha">
        {(["Sim", "Não"] as const).map((n, i) => {
          const x = porNome(n);
          const on = v.valor_nome === n;
          return (
            <button
              key={n}
              type="button"
              disabled={travado}
              onClick={() => mudar({ ...v, valor_nome: on ? "" : n, valor_id: on ? null : (x?.id ?? null) })}
              className={`px-[13px] py-[6px] text-[12.5px] ${i ? "border-l border-linha" : ""} ${on ? "bg-tinta font-semibold text-superficie" : "text-suave"}`}
            >
              {n}
            </button>
          );
        })}
      </span>
    );
  } else if (a.tipo === "number_unit") {
    const un = v.unidade ?? a.unidadePadrao ?? a.unidades[0] ?? "";
    controle = (
      <>
        <input
          className={`${ENTRADA} ${CURTA} ${MONO}`}
          inputMode="decimal"
          value={v.valor_nome}
          disabled={travado}
          onChange={(e) => mudar({ ...v, valor_nome: e.target.value, unidade: un || null, valor_id: null })}
        />
        <select
          className="w-auto border-0 border-b border-linha bg-transparent px-[2px] py-[7px] text-[13px]"
          value={un}
          disabled={travado}
          onChange={(e) => mudar({ ...v, unidade: e.target.value })}
        >
          {a.unidades.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
      </>
    );
  } else if (a.tipo === "number") {
    controle = (
      <input
        className={`${ENTRADA} ${CURTA} ${MONO}`}
        inputMode="decimal"
        value={v.valor_nome}
        disabled={travado}
        onChange={(e) => mudar({ ...v, valor_nome: e.target.value, valor_id: null })}
      />
    );
  } else {
    controle = (
      <>
        <input
          className={ENTRADA}
          list={a.valores.length ? lista : undefined}
          value={v.valor_nome}
          maxLength={a.max ?? undefined}
          disabled={travado}
          placeholder={
            a.multi
              ? a.valores.length
                ? `uma ou mais de ${a.valores.length} opções do ML, separadas por ;`
                : "um ou mais valores, separados por ;"
              : a.valores.length
                ? "Escolha uma opção"
                : ""
          }
          onChange={(e) => {
            const nome = e.target.value;
            mudar({ ...v, valor_nome: nome, valor_id: a.multi ? null : (porNome(nome)?.id ?? null) });
          }}
        />
        {a.valores.length > 0 && (
          <datalist id={lista}>
            {a.valores.map((x) => (
              <option key={x.id} value={x.nome} />
            ))}
          </datalist>
        )}
        {a.valores.length > 0 && <span className="whitespace-nowrap text-[10.5px] text-suave">{a.valores.length} opções do ML</span>}
        {fora && (
          <span className="rounded border border-atencao-linha bg-atencao-bg px-[6px] py-[2px] text-[10.5px] text-atencao">
            digitado — fora da lista do ML, não entra nos filtros da busca
          </span>
        )}
      </>
    );
  }

  return (
    <div className={`${LIN} ${esmaece ? "opacity-45" : ""}`}>
      <div className={ROT} title={a.dica ?? undefined}>
        {a.nome}
        {a.grupo === "obrigatorio" && <span className={`${OB} font-bold uppercase tracking-[0.04em] !text-critico`}>obrigatório</span>}
        {esmaece && <span className={OB}>só se não tiver EAN</span>}
      </div>
      <div className={AREA}>
        {controle}
        {novo && (
          <span className="rounded border border-ok-linha bg-ok-bg px-[6px] py-[2px] text-[10px] font-bold uppercase tracking-[0.04em] text-ok">novo nesta categoria</span>
        )}
        <button
          type="button"
          disabled={!podeMexer}
          onClick={() => mudar({ ...v, nao_se_aplica: !na })}
          title="Não se aplica a este produto"
          className={`rounded-full px-2 py-[5px] text-[10px] font-bold tracking-[0.04em] ${na ? "bg-[#1e5f85] text-white" : "bg-[#cfe6f5] text-[#1e5f85]"}`}
        >
          N/A
        </button>
      </div>
    </div>
  );
}
