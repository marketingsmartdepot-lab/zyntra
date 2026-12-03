"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, useTransition } from "react";
import { CampoCategoria } from "./categoria";
import { FichaTecnica, type EstadoFicha, type Valor } from "./ficha";
import { lerFicha, salvarProduto, type EstadoSalvar } from "./acoes";
import type { AtributoML } from "./ml";
import {
  AREA, BTN_CHEIO, CURTA, DIVISOR, ELO, ENTRADA, LIN, MEDIA, MONO, OB, OBS, ROT, SELECT,
  FAIXA_CRITICO, FAIXA_ATENCAO,
} from "./estilo";

export type DadosProduto = {
  id: string;
  codigo: string;
  descricao: string;
  ean: string | null;
  estoque: number;
  formato: string;
  preco_venda: number | null;
  unidade: string | null;
  peso_liquido_g: number | null;
  profundidade_cm: number | null;
  largura_cm: number | null;
  altura_cm: number | null;
  peso_bruto_g: number | null;
  embalagem_altura_cm: number | null;
  embalagem_largura_cm: number | null;
  embalagem_comprimento_cm: number | null;
  capacidade_embalagem: number | null;
  video_url: string | null;
  modelo: string | null;
  marca: string | null;
  condicao: string;
  voltagem: string | null;
  garantia_valor: number | null;
  garantia_unidade: string | null;
  tipo_garantia: string | null;
  descricao_longa: string | null;
  descricao_resumida: string | null;
  descricao_marketplace: string | null;
  ncm: string | null;
  cest: string | null;
  origem: number | null;
  aliq_importacao: number | null;
  aliq_nacional: number | null;
  aliq_estadual: number | null;
  aliq_municipal: number | null;
  bc_icms_st_retido: number | null;
  icms_st_retido: number | null;
  icms_substituto: number | null;
  codigo_anvisa: string | null;
  preco_maximo_consumidor: number | null;
  meta_title: string | null;
  meta_description: string | null;
};

const ABAS = [
  ["conteudo", "Conteúdo"],
  ["descricao", "Descrição"],
  ["imposto", "Imposto"],
  ["seo", "SEO"],
  ["imagens", "Imagens"],
  ["ficha", "Ficha técnica"],
  ["anuncios", "Anúncios"],
] as const;
type Aba = (typeof ABAS)[number][0];

const ORIGENS = [
  "0 - Nacional, exceto as indicadas nos códigos 3, 4, 5 e 8",
  "1 - Estrangeira - Importação direta, exceto a indicada no código 6",
  "2 - Estrangeira - Adquirida no mercado interno, exceto a indicada no código 7",
  "3 - Nacional, mercadoria ou bem com Conteúdo de Importação superior a 40% e inferior ou igual a 70%",
  "4 - Nacional, cuja produção tenha sido feita em conformidade com os processos produtivos básicos",
  "5 - Nacional, mercadoria ou bem com Conteúdo de Importação inferior ou igual a 40%",
  "6 - Estrangeira - Importação direta, sem similar nacional, constante em lista da CAMEX",
  "7 - Estrangeira - Adquirida no mercado interno, sem similar nacional, constante em lista da CAMEX",
  "8 - Nacional, mercadoria ou bem com Conteúdo de Importação superior a 70%",
];

/** Número do banco no formato brasileiro, para o campo. */
function br(n: number | null): string {
  return n === null || n === undefined ? "" : String(n).replace(".", ",");
}

export function Produto({
  d,
  podeMexer,
  categoriaInicial,
  fichaInicial,
  valoresIniciais,
  imagens,
  anuncios,
  abaInicial,
}: {
  d: DadosProduto;
  podeMexer: boolean;
  categoriaInicial: { id: string | null; caminho: string[] };
  fichaInicial: EstadoFicha;
  valoresIniciais: Record<string, Valor>;
  imagens: React.ReactNode;
  anuncios: React.ReactNode;
  abaInicial: Aba;
}) {
  const [aba, setAba] = useState<Aba>(abaInicial);
  const [estado, acao, salvando] = useActionState<EstadoSalvar, FormData>(salvarProduto.bind(null, d.id), { tentativa: 0 });
  const [nome, setNome] = useState(d.descricao);
  const [categoria, setCategoria] = useState(categoriaInicial);
  const [ficha, setFicha] = useState<EstadoFicha>(fichaInicial);
  const [valores, setValores] = useState<Record<string, Valor>>(valoresIniciais);
  const [novos, setNovos] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<string | null>(null);
  const [, iniciar] = useTransition();
  const [, iniciarSalvar] = useTransition();
  const [seo, setSeo] = useState({ t: d.meta_title ?? "", d: d.meta_description ?? "" });
  const [mkt, setMkt] = useState(d.descricao_marketplace ?? "");

  function trocarCategoria(id: string, caminho: string[]) {
    if (id === categoria.id) return;
    const antes: AtributoML[] = ficha.tipo === "ok" ? ficha.atributos : [];
    setCategoria({ id, caminho });
    setFicha({ tipo: "carregando" });
    iniciar(async () => {
      const r = await lerFicha(id);
      if (!r.ok) {
        setFicha({ tipo: "erro", erro: r.erro });
        return;
      }
      setFicha({ tipo: "ok", atributos: r.atributos });
      if (!antes.length) return;
      // O que a troca fez com o que já estava preenchido.
      const idsAntes = new Set(antes.filter((a) => a.grupo !== "ml").map((a) => a.id));
      const idsNovos = new Set(r.atributos.map((a) => a.id));
      const nomeDe = (l: AtributoML[], i: string) => l.find((a) => a.id === i)?.nome ?? i;
      const preenchidos = Object.keys(valores).filter((i) => idsAntes.has(i) && (valores[i].valor_nome || valores[i].nao_se_aplica));
      const ficam = preenchidos.filter((i) => idsNovos.has(i));
      const somem = preenchidos.filter((i) => !idsNovos.has(i));
      const nv = new Set(r.atributos.filter((a) => a.grupo !== "ml" && !idsAntes.has(a.id)).map((a) => a.id));
      setNovos(nv);
      setAviso(
        [
          "A categoria mudou e a ficha foi lida de novo no ML.",
          ficam.length ? `${ficam.length} campos preenchidos continuam, porque o atributo existe nas duas categorias: ${ficam.map((i) => nomeDe(r.atributos, i)).join(", ")}.` : "",
          somem.length ? `${somem.length} deixam de existir e não vão para o ML: ${somem.map((i) => nomeDe(antes, i)).join(", ")}.` : "",
          nv.size ? `${nv.size} campos novos apareceram, marcados em verde.` : "",
          "Nada é salvo antes de você clicar em Salvar produto.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    });
  }

  // A ficha que vai para o banco: só os atributos que a pessoa preenche nesta
  // categoria. Atributo de outra categoria que já estava salvo fica guardado.
  const fichaJson = useMemo(() => {
    if (ficha.tipo !== "ok") return "";
    return JSON.stringify(
      ficha.atributos
        .filter((a) => a.grupo !== "ml")
        .map((a) => {
          const v = valores[a.id];
          return {
            atributo_id: a.id,
            valor_id: v?.valor_id ?? null,
            valor_nome: v?.valor_nome ?? "",
            unidade: v?.unidade ?? null,
            nao_se_aplica: v?.nao_se_aplica ?? false,
          };
        }),
    );
  }, [ficha, valores]);

  const travado = !podeMexer;

  return (
    <>
      <div className="border-b border-linha bg-superficie px-5 pt-[13px]">
        <div className="text-[11.5px] text-suave">
          Catálogo / <Link href="/catalogo" className="text-suave">produtos</Link> / editar
        </div>
        <div className="mt-[6px] flex flex-wrap items-start gap-4">
          <h1 className="m-0 min-w-[240px] flex-1 text-[18px] leading-[1.3] tracking-[-0.02em] [text-wrap:balance]">{nome || d.codigo}</h1>
          {podeMexer && (
            <button type="submit" form="form-produto" disabled={salvando} className={BTN_CHEIO}>
              {salvando ? "Salvando…" : "Salvar produto"}
            </button>
          )}
        </div>
        <div className="mt-[14px] flex flex-wrap gap-[18px]">
          {ABAS.map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setAba(id);
                window.scrollTo(0, 0);
              }}
              className={`border-b-2 px-[1px] py-[9px] text-[11.5px] font-semibold uppercase tracking-[0.07em] ${aba === id ? "border-tinta text-tinta" : "border-transparent text-suave"}`}
            >
              {rotulo}
            </button>
          ))}
          <span className="px-[1px] py-[9px] text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[#b2aea4]">Histórico</span>
          <span className="px-[1px] py-[9px] text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[#b2aea4]">Timeline</span>
        </div>
      </div>

      {estado.falha && <div className={FAIXA_CRITICO}>{estado.falha}</div>}
      {estado.ok && <div className="border-b border-ok-linha bg-ok-bg px-5 py-[11px] text-[12.5px] font-semibold text-ok">Produto salvo.</div>}

      {/* onSubmit em vez de action: com action o React limpa o formulário
          depois de enviar, e uma falha apagaria o que a pessoa digitou. */}
      <form
        id="form-produto"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          iniciarSalvar(() => acao(fd));
        }}
      >
        <input type="hidden" name="categoria_ml_id" value={categoria.id ?? ""} />
        <input type="hidden" name="ficha" value={fichaJson} />

        {/* ------------------------------------------------ Conteúdo */}
        <section hidden={aba !== "conteudo"} className="max-w-[1180px] px-5 pb-10 pt-6">
          <div className={LIN}>
            <div className={ROT}>Nome <span className={OB}>obrigatório</span></div>
            <div className={AREA}>
              <input name="descricao" className={ENTRADA} value={nome} onChange={(e) => setNome(e.target.value)} disabled={travado} required />
              <p className="m-0 mt-1 w-full text-[11px] text-suave">{nome.length} caracteres utilizados</p>
            </div>
          </div>
          <div className={`${LIN} !items-start`}>
            <div className={`${ROT} md:pt-[9px]`}>Categoria principal</div>
            <div className={AREA}>
              <CampoCategoria skuId={d.id} titulo={nome} caminho={categoria.caminho} podeMexer={podeMexer} aoEscolher={trocarCategoria} />
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>SKU <span className={OB}>obrigatório</span></div>
            <div className={AREA}>
              <input className={`${ENTRADA} ${MEDIA} ${MONO}`} value={d.codigo} disabled readOnly />
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>EAN (GTIN)</div>
            <div className={AREA}>
              <input className={`${ENTRADA} ${MEDIA} ${MONO}`} value={d.ean ?? ""} disabled readOnly />
              <Link className={ELO} href={`/estoque/${d.id}`}>Outros EANs</Link>
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Tipo</div>
            <div className={AREA}>
              <select name="formato" className={`${SELECT} max-w-[180px]`} defaultValue={d.formato} disabled={travado}>
                <option value="simples">Simples</option>
                <option value="com_variacao">Com variação</option>
              </select>
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Preço R$</div>
            <div className={AREA}>
              <input name="preco_venda" inputMode="decimal" className={`${ENTRADA} ${CURTA} ${MONO}`} defaultValue={br(d.preco_venda)} disabled={travado} />
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Unidade</div>
            <div className={AREA}>
              <input name="unidade" className={`${ENTRADA} ${CURTA}`} defaultValue={d.unidade ?? ""} disabled={travado} />
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Estoque</div>
            <div className={AREA}>
              <input className={`${ENTRADA} ${CURTA} ${MONO}`} value={d.estoque} disabled readOnly />
              <Link className={ELO} href={`/estoque/${d.id}/lancamentos`}>Detalhes</Link>
              {d.estoque < 0 && <span className={`${OBS} font-semibold !text-atencao`}>negativo</span>}
            </div>
          </div>

          <hr className={DIVISOR} />
          <Medida nome="peso_liquido_g" rotulo="Peso" un="em gramas (g)" valor={d.peso_liquido_g} travado={travado} me1 />
          <Medida nome="profundidade_cm" rotulo="Comprimento" un="em centímetros (cm)" valor={d.profundidade_cm} travado={travado} me1 />
          <Medida nome="largura_cm" rotulo="Largura" un="em centímetros (cm)" valor={d.largura_cm} travado={travado} me1 />
          <Medida nome="altura_cm" rotulo="Altura" un="em centímetros (cm)" valor={d.altura_cm} travado={travado} me1 />

          <hr className={DIVISOR} />
          <Medida nome="peso_bruto_g" rotulo="Peso da embalagem de envio" un="em gramas (g)" valor={d.peso_bruto_g} travado={travado} />
          <Medida nome="embalagem_altura_cm" rotulo="Altura da embalagem de envio" un="em centímetros (cm)" valor={d.embalagem_altura_cm} travado={travado} />
          <Medida nome="embalagem_largura_cm" rotulo="Largura da embalagem de envio" un="em centímetros (cm)" valor={d.embalagem_largura_cm} travado={travado} />
          <Medida nome="embalagem_comprimento_cm" rotulo="Comprimento da embalagem de envio" un="em centímetros (cm)" valor={d.embalagem_comprimento_cm} travado={travado} />
          <Medida nome="capacidade_embalagem" rotulo="Capacidade de itens na embalagem de envio" un="unidades (un)" valor={d.capacidade_embalagem} travado={travado} />

          <hr className={DIVISOR} />
          <div className={LIN}>
            <div className={ROT}>Video URL</div>
            <div className={AREA}><input name="video_url" className={ENTRADA} defaultValue={d.video_url ?? ""} disabled={travado} /></div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Modelo</div>
            <div className={AREA}><input name="modelo" className={`${ENTRADA} ${MEDIA}`} defaultValue={d.modelo ?? ""} disabled={travado} /></div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Marca</div>
            <div className={AREA}><input name="marca" className={ENTRADA} defaultValue={d.marca ?? ""} disabled={travado} /></div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Condição</div>
            <div className={AREA}>
              <select name="condicao" className={`${SELECT} max-w-[180px]`} defaultValue={d.condicao} disabled={travado}>
                <option value="nao_especificado">Não especificado</option>
                <option value="novo">Novo</option>
                <option value="usado">Usado</option>
              </select>
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Voltagem</div>
            <div className={AREA}>
              <select name="voltagem" className={SELECT} defaultValue={d.voltagem ?? ""} disabled={travado}>
                <option value="">Selecione uma opção na lista.</option>
                <option value="110V">110V</option>
                <option value="127V">127V</option>
                <option value="220V">220V</option>
                <option value="Bivolt">Bivolt</option>
              </select>
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Garantia</div>
            <div className={AREA}>
              <input name="garantia_valor" inputMode="numeric" className={`${ENTRADA} ${CURTA} ${MONO}`} defaultValue={d.garantia_valor ?? ""} disabled={travado} />
              <select name="garantia_unidade" className={`${SELECT} max-w-[180px]`} defaultValue={d.garantia_unidade ?? "meses"} disabled={travado}>
                <option value="dias">dias</option>
                <option value="meses">meses</option>
                <option value="anos">anos</option>
              </select>
            </div>
          </div>
          <div className={LIN}>
            <div className={ROT}>Tipo de garantia</div>
            <div className={AREA}>
              <select name="tipo_garantia" className={SELECT} defaultValue={d.tipo_garantia ?? ""} disabled={travado}>
                <option value="">Selecione uma opção na lista.</option>
                <option value="Garantia de fábrica">Garantia de fábrica</option>
                <option value="Garantia do vendedor">Garantia do vendedor</option>
                <option value="Sem garantia">Sem garantia</option>
              </select>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Descrição */}
        <section hidden={aba !== "descricao"} className="max-w-[1180px] px-5 pb-10 pt-6">
          <div className={`${LIN} !items-start`}>
            <div className={`${ROT} md:pt-3`}>Descrição</div>
            <div className={AREA}>
              <textarea name="descricao_longa" rows={16} className={`${ENTRADA} !max-w-[820px] leading-[1.7]`} defaultValue={d.descricao_longa ?? ""} disabled={travado} />
            </div>
          </div>
          <div className={`${LIN} !items-start`}>
            <div className={`${ROT} md:pt-3`}>Descrição resumida</div>
            <div className={AREA}>
              <textarea name="descricao_resumida" rows={4} className={`${ENTRADA} !max-w-[820px]`} defaultValue={d.descricao_resumida ?? ""} disabled={travado} />
            </div>
          </div>
          <div className={`${LIN} !items-start`}>
            <div className={`${ROT} md:pt-[2px]`}>Descrição do marketplace</div>
            <div className={AREA}>
              <textarea name="descricao_marketplace" rows={4} className={`${ENTRADA} !max-w-[820px]`} value={mkt} onChange={(e) => setMkt(e.target.value)} disabled={travado} />
              <p className="m-0 mt-1 w-full text-[11px] text-suave">{mkt.length} caracteres utilizados</p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Imposto */}
        <section hidden={aba !== "imposto"} className="max-w-[1180px] px-5 pb-10 pt-6">
          <Campo nome="ncm" rotulo="NCM" valor={d.ncm} travado={travado} />
          <Campo nome="cest" rotulo="CEST" valor={d.cest} travado={travado} />
          <div className={LIN}>
            <div className={ROT}>Origem</div>
            <div className={AREA}>
              <select name="origem" className={SELECT} defaultValue={d.origem === null ? "" : String(d.origem)} disabled={travado}>
                <option value="">Selecione uma opção na lista.</option>
                {ORIGENS.map((o, i) => (
                  <option key={i} value={i}>{o}</option>
                ))}
              </select>
            </div>
          </div>
          <Campo nome="aliq_importacao" rotulo="Alíq. importação" valor={br(d.aliq_importacao)} travado={travado} />
          <Campo nome="aliq_nacional" rotulo="Alíq. nacional" valor={br(d.aliq_nacional)} travado={travado} />
          <Campo nome="aliq_estadual" rotulo="Alíq. estadual" valor={br(d.aliq_estadual)} travado={travado} />
          <Campo nome="aliq_municipal" rotulo="Alíq. municipal" valor={br(d.aliq_municipal)} travado={travado} />
          <Campo nome="bc_icms_st_retido" rotulo="BC ICMS ST retido" valor={br(d.bc_icms_st_retido)} travado={travado} />
          <Campo nome="icms_st_retido" rotulo="ICMS ST retido" valor={br(d.icms_st_retido)} travado={travado} />
          <Campo nome="icms_substituto" rotulo="ICMS substituto" valor={br(d.icms_substituto)} travado={travado} />
          <Campo nome="codigo_anvisa" rotulo="Código Anvisa" valor={d.codigo_anvisa} travado={travado} />
          <Campo nome="preco_maximo_consumidor" rotulo="Preço máximo ao consumidor" valor={br(d.preco_maximo_consumidor)} travado={travado} />
        </section>

        {/* ------------------------------------------------ SEO */}
        <section hidden={aba !== "seo"} className="max-w-[1180px] px-5 pb-10 pt-6">
          <div className={LIN}>
            <div className={ROT}>Meta title</div>
            <div className={AREA}>
              <input name="meta_title" className={`${ENTRADA} !max-w-[820px]`} value={seo.t} onChange={(e) => setSeo({ ...seo, t: e.target.value })} disabled={travado} />
              <p className="m-0 mt-1 w-full max-w-[820px] text-right text-[11px] text-suave">{seo.t.length} caracteres utilizados</p>
            </div>
          </div>
          <div className={`${LIN} !items-start`}>
            <div className={`${ROT} md:pt-[10px]`}>Meta description</div>
            <div className={AREA}>
              <textarea name="meta_description" rows={7} className={`${ENTRADA} !max-w-[820px]`} value={seo.d} onChange={(e) => setSeo({ ...seo, d: e.target.value })} disabled={travado} />
              <p className="m-0 mt-1 w-full max-w-[820px] text-right text-[11px] text-suave">{seo.d.length} caracteres utilizados</p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Ficha técnica */}
        <section hidden={aba !== "ficha"}>
          <FichaTecnica
            categoria={categoria}
            estado={ficha}
            valores={valores}
            mudar={(id, v) => setValores((x) => ({ ...x, [id]: v }))}
            novos={novos}
            aviso={aviso}
            podeMexer={podeMexer}
          />
        </section>
      </form>

      <section hidden={aba !== "imagens"}>{imagens}</section>
      <section hidden={aba !== "anuncios"}>{anuncios}</section>

      {!podeMexer && <div className={FAIXA_ATENCAO}>Seu perfil só lê o catálogo.</div>}
    </>
  );
}

function Medida({ nome, rotulo, un, valor, travado, me1 }: { nome: string; rotulo: string; un: string; valor: number | null; travado: boolean; me1?: boolean }) {
  return (
    <div className={LIN}>
      <div className={ROT}>{rotulo}</div>
      <div className={AREA}>
        <input name={nome} inputMode="decimal" className={`${ENTRADA} ${CURTA} ${MONO}`} defaultValue={br(valor)} disabled={travado} />
        <span className={OBS}>{un}</span>
        {me1 && <span className={`${OBS} font-semibold !text-atencao`}>obrigatório para envio ME1</span>}
      </div>
    </div>
  );
}

function Campo({ nome, rotulo, valor, travado }: { nome: string; rotulo: string; valor: string | null; travado: boolean }) {
  return (
    <div className={LIN}>
      <div className={ROT}>{rotulo}</div>
      <div className={AREA}>
        <input name={nome} className={`${ENTRADA} ${MEDIA} ${MONO}`} defaultValue={valor ?? ""} disabled={travado} />
      </div>
    </div>
  );
}
