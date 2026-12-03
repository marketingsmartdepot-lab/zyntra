"use client";

import { useEffect, useState, useTransition } from "react";
import { BTN_PEQ } from "./estilo";
import { caminhoDaCategoria, categoriaDosAnuncios, filhosDaCategoria, preverCategoria, type NoCategoria } from "./acoes";

type Sugestao = { categoria_id: string; categoria: string; dominio: string; caminho: string[] };

/**
 * O campo "Categoria principal" do Conteúdo: um acordeão com uma linha por
 * canal e a engrenagem Prever / Alterar / Reimportar, como na Lexos.
 * Alterar abre a árvore inteira do ML, nível por nível.
 */
export function CampoCategoria({
  skuId,
  titulo,
  caminho,
  podeMexer,
  aoEscolher,
}: {
  skuId: string;
  titulo: string;
  caminho: string[];
  podeMexer: boolean;
  aoEscolher: (id: string, caminho: string[]) => void;
}) {
  const [aberto, setAberto] = useState(true);
  const [menu, setMenu] = useState<"principal" | "shopee" | null>(null);
  const [caixa, setCaixa] = useState<{ tipo: "previsao"; s: Sugestao[] } | { tipo: "aviso"; texto: string } | null>(null);
  const [arvore, setArvore] = useState(false);
  const [trabalhando, iniciar] = useTransition();

  useEffect(() => {
    if (!menu) return;
    const fechar = () => setMenu(null);
    document.addEventListener("click", fechar);
    return () => document.removeEventListener("click", fechar);
  }, [menu]);

  const texto = caminho.length ? caminho.join(" > ") : "Sem categoria";

  function prever() {
    iniciar(async () => {
      const r = await preverCategoria(titulo);
      setCaixa(r.ok ? { tipo: "previsao", s: r.sugestoes } : { tipo: "aviso", texto: `Não deu para prever: ${r.erro}.` });
    });
  }
  function reimportar() {
    iniciar(async () => {
      const id = await categoriaDosAnuncios(skuId);
      if (!id) {
        setCaixa({ tipo: "aviso", texto: "Nenhum anúncio deste produto no ML para trazer a categoria." });
        return;
      }
      const r = await preverCaminho(id);
      aoEscolher(id, r);
      setCaixa({ tipo: "aviso", texto: `Categoria trazida dos anúncios: ${r.join(" > ")}. Salve o produto para gravar.` });
    });
  }

  return (
    <div className="w-full max-w-[760px] rounded-[7px] border border-linha bg-superficie">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        className={`flex w-full justify-between gap-[10px] border-b border-linha-suave bg-[#faf9f6] px-3 py-[9px] text-left text-[13px] ${caminho.length ? "text-tinta" : "text-critico"}`}
      >
        <span className="truncate">{texto}</span>
        <span className="text-[10px] text-suave">{aberto ? "▴" : "▾"}</span>
      </button>
      {aberto && (
        <div className="flex flex-col gap-3 px-3 pb-4 pt-[14px]">
          <Linha
            canal="Principal"
            caminho={texto}
            aberto={menu === "principal"}
            abrir={() => setMenu(menu === "principal" ? null : "principal")}
            itens={
              podeMexer
                ? [
                    ["Prever", prever],
                    ["Alterar", () => setArvore(true)],
                    ["Reimportar", reimportar],
                  ]
                : []
            }
          />
          <Linha
            canal="Shopee"
            caminho="—"
            aberto={menu === "shopee"}
            abrir={() => setMenu(menu === "shopee" ? null : "shopee")}
            itens={(["Prever", "Alterar", "Reimportar"] as const).map((n) => [
              n,
              () => setCaixa({ tipo: "aviso", texto: "A árvore de categorias da Shopee vem da própria Shopee, e o ZYNTRA ainda não tem conexão com a Shopee." }),
            ])}
          />
          {trabalhando && <p className="m-0 text-[12px] text-suave">Perguntando ao Mercado Livre…</p>}
          {caixa?.tipo === "aviso" && (
            <div className="rounded-lg border border-linha bg-[#fbfaf7] p-3 text-[12px] text-suave">{caixa.texto}</div>
          )}
          {caixa?.tipo === "previsao" && (
            <div className="rounded-lg border border-linha bg-[#fbfaf7] p-3">
              <div className="mb-[9px] text-[12px] text-suave">
                O que o Mercado Livre sugere para o título <b className="text-tinta">“{titulo}”</b>, na ordem dele. Vocês escolhem — nada muda sozinho.
              </div>
              {caixa.s.length === 0 && <p className="m-0 text-[12px] text-suave">O ML não sugeriu nada para esse título.</p>}
              {caixa.s.map((s, n) => (
                <div key={s.categoria_id + n} className="flex flex-wrap items-center gap-[10px] border-t border-linha-suave py-2">
                  <span className="w-[18px] font-mono text-[11px] text-suave">{n + 1}º</span>
                  <span className="min-w-[220px] flex-1 text-[12.5px]">
                    {s.caminho.slice(0, -1).join(" > ")}
                    {s.caminho.length > 1 ? " > " : ""}
                    <b className="font-semibold">{s.caminho.at(-1) ?? s.categoria}</b>
                  </span>
                  <button
                    type="button"
                    className={BTN_PEQ}
                    onClick={() => {
                      aoEscolher(s.categoria_id, s.caminho.length ? s.caminho : [s.categoria]);
                      setCaixa(null);
                    }}
                  >
                    Usar esta
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {arvore && (
        <Arvore
          fechar={() => setArvore(false)}
          escolher={(id, cam) => {
            aoEscolher(id, cam);
            setArvore(false);
            setCaixa(null);
          }}
        />
      )}
    </div>
  );
}

async function preverCaminho(id: string): Promise<string[]> {
  return (await caminhoDaCategoria(id)).map((c) => c.nome);
}

function Linha({
  canal,
  caminho,
  aberto,
  abrir,
  itens,
}: {
  canal: string;
  caminho: string;
  aberto: boolean;
  abrir: () => void;
  itens: (readonly [string, () => void])[];
}) {
  return (
    <div className="grid grid-cols-[70px_minmax(0,1fr)_auto] items-center gap-[10px]">
      <span className="text-right text-[12px] text-suave">{canal}</span>
      <span className="truncate rounded bg-[#f1efea] px-[10px] py-[7px] text-[12.5px]">{caminho}</span>
      <div className="relative">
        <button
          type="button"
          disabled={!itens.length}
          onClick={(e) => {
            e.stopPropagation();
            abrir();
          }}
          className="px-[6px] py-1 text-[13px] text-suave disabled:opacity-40"
        >
          ⚙ ▾
        </button>
        {aberto && (
          <div className="absolute right-0 top-7 z-10 min-w-[140px] rounded-[7px] border border-linha bg-superficie py-1 shadow-[0_6px_18px_rgba(17,25,28,.14)]">
            {itens.map(([nome, fn]) => (
              <button key={nome} type="button" onClick={fn} className="block w-full px-[14px] py-[7px] text-left text-[12.5px] hover:bg-fundo">
                {nome}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** A janela "Categorias": as 12.233 categorias do ML, um nível por vez. */
function Arvore({ fechar, escolher }: { fechar: () => void; escolher: (id: string, caminho: string[]) => void }) {
  const [pilha, setPilha] = useState<{ id: string; nome: string }[]>([]);
  const [lista, setLista] = useState<NoCategoria[] | null>(null);
  const [, iniciar] = useTransition();
  const atual = pilha.at(-1) ?? null;

  useEffect(() => {
    let vivo = true;
    filhosDaCategoria(atual?.id ?? null).then((l) => {
      if (vivo) setLista(l);
    });
    return () => {
      vivo = false;
    };
  }, [atual?.id]);

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-[rgba(17,25,28,.45)] p-4" onClick={fechar}>
      <div className="flex max-h-[86vh] w-[min(380px,100%)] flex-col rounded-md bg-superficie" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 pt-3 text-right text-[18px]">
          <button type="button" onClick={fechar} aria-label="Fechar">×</button>
        </div>
        <div className="mx-[10px] flex items-center gap-[10px] border-b border-linha-suave px-4 pb-[10px] pt-[6px] text-[15px] font-semibold">
          {atual && (
            <button type="button" className="font-normal text-suave" onClick={() => { setLista(null); setPilha(pilha.slice(0, -1)); }}>
              ←
            </button>
          )}
          <span className="truncate">{atual?.nome ?? "Categorias"}</span>
        </div>
        <div className="overflow-y-auto px-[10px] pb-3 pt-[6px]">
          {lista === null && <p className="m-2 text-[12px] text-suave">Carregando…</p>}
          {lista?.map((c) => (
            <button
              key={c.id}
              type="button"
              className="flex w-full justify-between gap-2 rounded px-2 py-[7px] text-left text-[12px] hover:bg-fundo"
              onClick={() =>
                iniciar(() => {
                  if (c.folha) {
                    escolher(c.id, [...pilha.map((p) => p.nome), c.nome]);
                  } else {
                    setLista(null);
                    setPilha([...pilha, { id: c.id, nome: c.nome }]);
                  }
                })
              }
            >
              <span>{c.nome}</span>
              {!c.folha && <span className="text-[#b0ada4]">›</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
