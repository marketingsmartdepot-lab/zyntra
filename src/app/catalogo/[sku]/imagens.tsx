"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { criarClienteNavegador } from "@/lib/supabase/client";
import {
  mandarFotosParaTodas, mudarOrdem, registrarImagem, removerImagem, usarFotosProprias, voltarFotosPadrao,
} from "./acoes";
import { BTN, BTN_CHEIO, BTN_PEQ, FAIXA_CRITICO, FAIXA_INFO, FAIXA_PROPRIA, TD, TH } from "./estilo";

export type Imagem = { id: string; ordem: number; url: string };
export type Propria = Imagem & { conta_id: string | null; anuncio_id: string | null };
export type ContaFotos = { id: string; apelido: string; anuncios: { id: string; titulo: string }[] };

/**
 * A aba Imagens. Como na Lexos: Editar mexe só na ordem, Deletar e Adicionar
 * imagens. Diferente da Lexos, por pedido dela: "Fotos de" escolhe se são as
 * fotos padrão, as de uma conta ou as de um anúncio — vale o mais específico.
 */
export function Imagens({
  skuId,
  padrao,
  proprias,
  contas,
  podeMexer,
}: {
  skuId: string;
  padrao: Imagem[];
  proprias: Propria[];
  contas: ContaFotos[];
  podeMexer: boolean;
}) {
  const router = useRouter();
  const [escolha, setEscolha] = useState(""); // "" | "c:<conta>" | "a:<anuncio>"
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [apagar, setApagar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);

  const contaDoAnuncio = new Map<string, string>();
  const tituloDoAnuncio = new Map<string, string>();
  for (const c of contas) for (const a of c.anuncios) {
    contaDoAnuncio.set(a.id, c.id);
    tituloDoAnuncio.set(a.id, a.titulo);
  }
  const apelido = new Map(contas.map((c) => [c.id, c.apelido]));
  const daConta = (c: string) => proprias.filter((p) => p.conta_id === c).sort((x, y) => x.ordem - y.ordem);
  const doAnuncio = (a: string) => proprias.filter((p) => p.anuncio_id === a).sort((x, y) => x.ordem - y.ordem);
  const contasProprias = contas.filter((c) => daConta(c.id).length);
  const anunciosProprios = [...new Set(proprias.filter((p) => p.anuncio_id).map((p) => p.anuncio_id as string))];

  // O que está na tela agora, e de onde vem.
  let lista: Imagem[];
  let origem: "padrao" | "conta" | "anuncio";
  let contaId: string | null = null;
  let anuncioId: string | null = null;
  let rotulo: string;
  if (escolha.startsWith("c:")) {
    contaId = escolha.slice(2);
    const l = daConta(contaId);
    origem = l.length ? "conta" : "padrao";
    lista = l.length ? l : padrao;
    rotulo = apelido.get(contaId) ?? "";
  } else if (escolha.startsWith("a:")) {
    anuncioId = escolha.slice(2);
    const la = doAnuncio(anuncioId);
    const lc = daConta(contaDoAnuncio.get(anuncioId) ?? "");
    origem = la.length ? "anuncio" : lc.length ? "conta" : "padrao";
    lista = la.length ? la : lc.length ? lc : padrao;
    rotulo = anuncioId;
  } else {
    origem = "padrao";
    lista = padrao;
    rotulo = "padrão do produto";
  }
  // Mexer na lista só onde ela é dela mesma: padrão na visão padrão, próprias
  // da conta na visão da conta, próprias do anúncio na visão do anúncio.
  const editavel =
    podeMexer && ((!contaId && !anuncioId) || (contaId && origem === "conta") || (anuncioId && origem === "anuncio"));

  function feito(r: { ok: boolean; mensagem?: string }) {
    if (!r.ok) setErro(r.mensagem ?? "Não deu certo.");
    else {
      setErro(null);
      router.refresh();
    }
  }

  async function enviar(arquivos: FileList) {
    setErro(null);
    setEnviando(true);
    try {
      const supabase = criarClienteNavegador();
      for (const [i, f] of [...arquivos].entries()) {
        const ext = (f.name.split(".").pop() ?? "jpg").toLowerCase();
        const caminho = `${skuId}/${Date.now()}-${i}.${ext}`;
        const { error } = await supabase.storage.from("produtos").upload(caminho, f, { contentType: f.type });
        if (error) {
          setErro(`${f.name}: ${error.message}`);
          return;
        }
        const url = supabase.storage.from("produtos").getPublicUrl(caminho).data.publicUrl;
        const r = await registrarImagem(skuId, url, contaId, anuncioId);
        if (!r.ok) {
          setErro(r.mensagem ?? "Não deu certo.");
          return;
        }
      }
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "não foi possível enviar");
    } finally {
      setEnviando(false);
      if (campo.current) campo.current.value = "";
    }
  }

  const banner = (() => {
    if (!contaId && !anuncioId) {
      return (
        <div className={FAIXA_INFO}>
          <b>Fotos padrão do produto.</b> Vão para todo anúncio que não tem fotos próprias nem está numa conta com fotos próprias.
          {contasProprias.length > 0 && ` Contas com fotos próprias: ${contasProprias.map((c) => c.apelido).join(", ")}.`}
          {anunciosProprios.length > 0 && ` Anúncios com fotos próprias: ${anunciosProprios.join(", ")}.`}
          {podeMexer && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={BTN_PEQ} disabled={ocupado || !proprias.length} onClick={() => iniciar(async () => feito(await mandarFotosParaTodas(skuId)))}>
                Mandar estas fotos para todas as contas e anúncios
              </button>
              <span className="text-[11px]">inclusive os que têm fotos próprias, que voltam a usar as padrão</span>
            </div>
          )}
        </div>
      );
    }
    if (contaId) {
      const nome = apelido.get(contaId);
      return (
        <div className={origem === "conta" ? FAIXA_PROPRIA : FAIXA_INFO}>
          {origem === "conta" ? (
            <><b>Fotos próprias da conta {nome}.</b> Valem para os anúncios desta conta. Mudar as fotos padrão não muda esta conta.</>
          ) : (
            <><b>{nome} usa as fotos padrão do produto.</b></>
          )}
          {podeMexer && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {origem === "conta" ? (
                <button type="button" className={BTN_PEQ} disabled={ocupado} onClick={() => iniciar(async () => feito(await voltarFotosPadrao(skuId, contaId, null)))}>
                  Voltar a usar as fotos padrão
                </button>
              ) : (
                <>
                  <button type="button" className={BTN_PEQ} disabled={ocupado} onClick={() => iniciar(async () => feito(await usarFotosProprias(skuId, contaId, null)))}>
                    Usar fotos próprias nesta conta
                  </button>
                  <span className="text-[11px]">começa com uma cópia das fotos padrão</span>
                </>
              )}
            </div>
          )}
        </div>
      );
    }
    const c = apelido.get(contaDoAnuncio.get(anuncioId!) ?? "");
    const deOnde = origem === "anuncio" ? "deste anúncio" : origem === "conta" ? `da conta ${c}` : "padrão do produto";
    return (
      <div className={origem === "padrao" ? FAIXA_INFO : FAIXA_PROPRIA}>
        {origem === "anuncio" ? (
          <><b>Fotos próprias deste anúncio</b> ({anuncioId}, conta {c}). Mudar as fotos da conta ou as padrão não muda este anúncio.</>
        ) : (
          <><b>Este anúncio usa as fotos {deOnde}.</b> {origem === "conta" ? "Muda quando as fotos da conta mudarem." : "Muda quando as fotos padrão mudarem."}</>
        )}
        {podeMexer && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {origem === "anuncio" ? (
              <button type="button" className={BTN_PEQ} disabled={ocupado} onClick={() => iniciar(async () => feito(await voltarFotosPadrao(skuId, null, anuncioId)))}>
                Voltar a usar as fotos {daConta(contaDoAnuncio.get(anuncioId!) ?? "").length ? "da conta" : "padrão"}
              </button>
            ) : (
              <>
                <button type="button" className={BTN_PEQ} disabled={ocupado} onClick={() => iniciar(async () => feito(await usarFotosProprias(skuId, null, anuncioId)))}>
                  Usar fotos próprias neste anúncio
                </button>
                <span className="text-[11px]">começa com uma cópia das fotos que ele usa hoje</span>
              </>
            )}
          </div>
        )}
      </div>
    );
  })();

  const sel = lista.find((i) => i.id === selecionada) ? selecionada : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-linha bg-superficie px-5 py-3">
        <span className="text-[12.5px] font-semibold">Fotos de</span>
        <select
          className="w-full max-w-[340px] border-0 border-b border-tinta bg-transparent px-[2px] py-[7px] text-[13px]"
          value={escolha}
          onChange={(e) => {
            setEscolha(e.target.value);
            setSelecionada(null);
            setEditando(null);
            setApagar(false);
          }}
        >
          <option value="">Padrão do produto — todas as contas</option>
          {contas.map((c) => (
            <optgroup key={c.id} label={`${c.apelido}${daConta(c.id).length ? " · fotos próprias da conta" : ""}`}>
              <option value={`c:${c.id}`}>Todos os {c.anuncios.length} anúncios desta conta</option>
              {c.anuncios.map((a) => (
                <option key={a.id} value={`a:${a.id}`}>
                  ↳ {a.id} — {a.titulo}
                  {doAnuncio(a.id).length ? " · fotos próprias" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="text-[11px] text-suave">
          {contas.length} contas · {contas.length - contasProprias.length} usam as fotos padrão · {contasProprias.length} com fotos próprias da conta ·{" "}
          {anunciosProprios.length} anúncio{anunciosProprios.length === 1 ? "" : "s"} com fotos próprias
        </span>
      </div>
      {banner}
      {erro && <div className={FAIXA_CRITICO}>{erro}</div>}

      <div className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie px-5 py-[10px]">
        <button type="button" className={BTN} disabled={!editavel || !sel} onClick={() => setEditando(sel)}>
          Editar
        </button>
        {apagar && sel ? (
          <span className="flex items-center gap-2 text-[12.5px]">
            Apagar a imagem selecionada?
            <button
              type="button"
              className={`${BTN} !border-critico-linha !text-critico`}
              disabled={ocupado}
              onClick={() =>
                iniciar(async () => {
                  feito(await removerImagem(skuId, sel));
                  setApagar(false);
                  setSelecionada(null);
                })
              }
            >
              Apagar
            </button>
            <button type="button" className={BTN} onClick={() => setApagar(false)}>Não</button>
          </span>
        ) : (
          <button type="button" className={BTN} disabled={!editavel || !sel} onClick={() => setApagar(true)}>
            Deletar
          </button>
        )}
        <input ref={campo} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => e.target.files?.length && enviar(e.target.files)} />
        <button type="button" className={BTN_CHEIO} disabled={!editavel || enviando} onClick={() => campo.current?.click()}>
          {enviando ? "Enviando…" : "Adicionar imagens"}
        </button>
        <span className="ml-auto text-[11.5px] text-suave">
          {lista.length} imagens{lista.length ? ` · ordem 0 a ${lista.length - 1}` : ""} · {rotulo}
        </span>
      </div>

      <div className="overflow-x-auto bg-superficie">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[220px] !text-center`}>Imagem</th>
              <th className={`${TH} !text-center`}>Ordem</th>
              <th className={`${TH} w-[130px] !text-right`}>Editar</th>
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={3} className={`${TD} py-8 text-center text-[13px] text-suave`}>
                  Sem fotos. Adicione as imagens, ou espere a varredura dos anúncios trazer as fotos do ML.
                </td>
              </tr>
            )}
            {lista.map((im, i) => (
              <tr
                key={im.id}
                onClick={() => editavel && setSelecionada(im.id)}
                className={`${editavel ? "cursor-pointer" : ""} ${sel === im.id ? "bg-[#fdf9f0]" : ""}`}
              >
                <td className={`${TD} py-3 text-center`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={im.url} alt="" className="inline-block h-24 w-24 rounded-[7px] border border-linha bg-fundo object-contain" />
                  {i === 0 && <span className="mt-1 block text-center font-mono text-[10px] text-suave">capa</span>}
                </td>
                <td className={`${TD} text-center`}>
                  {editando === im.id ? (
                    <OrdemEditavel
                      inicial={i}
                      salvar={(n) =>
                        iniciar(async () => {
                          feito(await mudarOrdem(skuId, im.id, n));
                          setEditando(null);
                        })
                      }
                      cancelar={() => setEditando(null)}
                    />
                  ) : (
                    <span className="font-mono text-[14px]">{i}</span>
                  )}
                </td>
                <td className={`${TD} text-right`}>
                  <button
                    type="button"
                    className={BTN_PEQ}
                    disabled={!editavel}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelecionada(im.id);
                      setEditando(im.id);
                    }}
                  >
                    editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function OrdemEditavel({ inicial, salvar, cancelar }: { inicial: number; salvar: (n: number) => void; cancelar: () => void }) {
  const [v, setV] = useState(String(inicial));
  const ok = () => {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 0 && n !== inicial) salvar(n);
    else cancelar();
  };
  return (
    <input
      autoFocus
      inputMode="numeric"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={ok}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          ok();
        }
        if (e.key === "Escape") cancelar();
      }}
      className="w-[90px] border-0 border-b-[1.5px] border-tinta bg-transparent py-[3px] text-center font-mono text-[14px] outline-none"
    />
  );
}
