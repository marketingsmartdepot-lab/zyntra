"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { criarProduto, type EstadoNovo } from "./acoes";

const FALHAS: Record<string, string> = {
  sem_permissao: "Seu perfil não pode criar produto.",
  nome_vazio: "O nome é obrigatório.",
  codigo_vazio: "O código (SKU) é obrigatório.",
  codigo_ja_existe: "Esse código já existe:",
  ean_invalido: "O GTIN/EAN tem de 8 a 14 dígitos, só números.",
  ean_em_outro_produto: "Esse GTIN/EAN já é do produto",
  numero_invalido: "Algum campo de número tem letra ou símbolo. Use só números, com vírgula para os decimais.",
};

/**
 * O cadastro de produto novo, no formato do Bling: dados básicos em cima e
 * as abas Características e Estoque embaixo. Sem aba de imagem — imagem é do
 * Catálogo. O saldo não entra aqui: entra pelo cubinho ou pela planilha.
 */
export function FormularioNovo() {
  const [estado, criar, criando] = useActionState<EstadoNovo, FormData>(criarProduto, { tentativa: 0 });
  const [aba, setAba] = useState<"caracteristicas" | "estoque">("caracteristicas");
  const v = estado.valores ?? {};

  const falha = estado.falha
    ? estado.falha.startsWith("erro:")
      ? `Não deu certo: ${estado.falha.slice(5)}`
      : `${FALHAS[estado.falha] ?? "Não foi possível criar."}${estado.outro ? ` ${estado.outro}.` : ""}`
    : null;

  return (
    <form key={estado.tentativa} action={criar} className="m-5 rounded-[11px] border border-linha bg-superficie px-[22px] pb-[26px] pt-5">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/estoque" className="text-[12.5px] text-suave">← voltar para o saldo</Link>
          <h1 className="m-0 mt-[6px] text-[22px] font-bold tracking-[-0.02em]">Novo produto</h1>
        </div>
        <div className="flex gap-[10px]">
          <Link href="/estoque" className="rounded-[7px] border-[1.5px] border-ok px-[22px] py-[9px] text-[13px] font-semibold text-ok">Cancelar</Link>
          <button type="submit" disabled={criando} className="rounded-[7px] bg-ok px-[22px] py-[9px] text-[13px] font-semibold text-superficie disabled:opacity-60">
            {criando ? "Salvando…" : "Salvar produto"}
          </button>
        </div>
      </div>

      {falha && <p className="m-0 mb-4 rounded-[9px] border border-critico-linha bg-critico-bg px-4 py-3 text-[12.5px] font-semibold text-critico">{falha}</p>}

      <Campo rotulo="Nome" obrigatorio largo>
        <input name="nome" defaultValue={v.nome ?? ""} className={entrada} />
      </Campo>

      <div className="mt-[18px] grid grid-cols-1 gap-x-[18px] gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        <Campo rotulo="Código (SKU)" obrigatorio><input name="codigo" defaultValue={v.codigo ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Formato">
          <select name="formato" defaultValue={v.formato ?? "simples"} className={entrada}>
            <option value="simples">Simples (item único e sem variação)</option>
            <option value="com_variacao">Com variação</option>
          </select>
        </Campo>
        <Campo rotulo="Tipo">
          <select name="tipo_produto" defaultValue={v.tipo_produto ?? "produto"} className={entrada}>
            <option value="produto">Produto</option>
            <option value="servico">Serviço</option>
          </select>
        </Campo>
        <Campo rotulo="Situação">
          <label className="flex items-center gap-2 pt-[9px] text-[13px] text-suave">
            <input type="checkbox" name="ativo" defaultChecked={v.ativo === undefined ? true : v.ativo === "on"} /> Ativado
          </label>
        </Campo>
        <Campo rotulo="Preço venda"><input name="preco_venda" inputMode="decimal" defaultValue={v.preco_venda ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Unidade"><input name="unidade" defaultValue={v.unidade ?? "UN"} placeholder="Un, Pç, Kg" className={entrada} /></Campo>
        <Campo rotulo="Condição">
          <select name="condicao" defaultValue={v.condicao ?? "novo"} className={entrada}>
            <option value="nao_especificado">Não especificado</option>
            <option value="novo">Novo</option>
            <option value="usado">Usado</option>
          </select>
        </Campo>
      </div>

      <div className="mb-5 mt-[22px] flex flex-wrap gap-[26px] border-b border-linha">
        {(["caracteristicas", "estoque"] as const).map((a) => (
          <button key={a} type="button" onClick={() => setAba(a)}
            className={`border-b-2 px-[2px] py-[9px] text-[13.5px] ${aba === a ? "border-ok font-semibold text-tinta" : "border-transparent text-suave"}`}>
            {a === "caracteristicas" ? "Características" : "Estoque"}
          </button>
        ))}
      </div>

      {/* As duas abas ficam montadas: escondida não é removida, senão o que foi
          digitado nela não vai junto quando salvar. */}
      <div className={aba === "caracteristicas" ? "grid grid-cols-1 gap-x-[18px] gap-y-4 sm:grid-cols-2 lg:grid-cols-4" : "hidden"}>
        <Campo rotulo="Marca"><input name="marca" defaultValue={v.marca ?? ""} className={entrada} /></Campo>
        <Campo rotulo="Produção">
          <select name="producao" defaultValue={v.producao ?? "propria"} className={entrada}>
            <option value="propria">Própria</option>
            <option value="terceiros">Terceiros</option>
          </select>
        </Campo>
        <Campo rotulo="Data de validade"><input type="date" name="validade" defaultValue={v.validade ?? ""} className={entrada} /></Campo>
        <Campo rotulo="Frete grátis">
          <select name="frete_gratis" defaultValue={v.frete_gratis ?? "nao"} className={entrada}>
            <option value="nao">Não</option>
            <option value="sim">Sim</option>
          </select>
        </Campo>
        <Campo rotulo="Peso líquido (kg)"><input name="peso_liquido" inputMode="decimal" defaultValue={v.peso_liquido ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Peso bruto (kg)"><input name="peso_bruto" inputMode="decimal" defaultValue={v.peso_bruto ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Largura"><input name="largura" inputMode="decimal" defaultValue={v.largura ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Altura"><input name="altura" inputMode="decimal" defaultValue={v.altura ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Profundidade"><input name="profundidade" inputMode="decimal" defaultValue={v.profundidade ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Volumes"><input name="volumes" inputMode="numeric" defaultValue={v.volumes ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Itens p/ caixa"><input name="itens_por_caixa" inputMode="numeric" defaultValue={v.itens_por_caixa ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Unidade de medida">
          <select name="unidade_medida" defaultValue={v.unidade_medida ?? "centimetros"} className={entrada}>
            <option value="centimetros">Centímetros</option>
            <option value="metros">Metros</option>
            <option value="milimetros">Milímetros</option>
          </select>
        </Campo>
        <Campo rotulo="GTIN/EAN"><input name="ean" inputMode="numeric" defaultValue={v.ean ?? ""} className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="GTIN/EAN tributário"><input name="gtin_tributario" defaultValue={v.gtin_tributario ?? ""} placeholder="SEM GTIN" className={`${entrada} font-mono`} /></Campo>
        <Campo rotulo="Código DUN"><input name="dun" defaultValue={v.dun ?? ""} className={`${entrada} font-mono`} /></Campo>
      </div>

      <div className={aba === "estoque" ? "block" : "hidden"}>
        <div className="grid grid-cols-1 gap-x-[18px] gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Campo rotulo="Mínimo"><input name="estoque_minimo" inputMode="numeric" defaultValue={v.estoque_minimo ?? ""} className={`${entrada} font-mono`} /></Campo>
          <Campo rotulo="Máximo"><input name="estoque_maximo" inputMode="numeric" defaultValue={v.estoque_maximo ?? ""} className={`${entrada} font-mono`} /></Campo>
          <Campo rotulo="Crossdocking (dias)"><input name="crossdocking" inputMode="numeric" defaultValue={v.crossdocking ?? ""} className={`${entrada} font-mono`} /></Campo>
          <Campo rotulo="Localização"><input name="localizacao" defaultValue={v.localizacao ?? ""} className={entrada} /></Campo>
        </div>
        <p className="m-0 mt-[14px] text-[12px] leading-relaxed text-suave">
          O saldo não entra aqui: entra por fora, pelo cubinho da lista do Saldo ou pela planilha — como no Bling.
        </p>
      </div>
    </form>
  );
}

const entrada = "w-full rounded-[7px] border border-linha bg-superficie px-[11px] py-[9px] text-[13px]";

function Campo({ rotulo, obrigatorio, largo, children }: { rotulo: string; obrigatorio?: boolean; largo?: boolean; children: React.ReactNode }) {
  return (
    <label className={`flex flex-col gap-[6px] ${largo ? "w-full" : ""}`}>
      <span className="text-[12.5px]">{rotulo}{obrigatorio && <span className="text-critico"> *</span>}</span>
      {children}
    </label>
  );
}
