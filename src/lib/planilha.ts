import { unzipSync, strFromU8 } from "fflate";

/**
 * Lê a planilha de estoque: .xlsx ou .csv, primeira aba, e devolve as linhas
 * como { codigo, quantidade }.
 *
 * O .xlsx é um zip de XML. Para uma aba simples de duas colunas não precisa de
 * biblioteca de planilha: descompacta, lê as strings compartilhadas e as
 * células. Escrito à mão de propósito — as bibliotecas de Excel trocam de
 * versão toda semana e puxam dependências que ninguém conhece, e isto aqui só
 * precisa entender o que o Bling e o Excel exportam.
 *
 * Não decide o que é quantidade válida: devolve o texto como veio, só tirando
 * o ",0000" que o Bling põe. Quem julga é a função do banco, que nomeia cada
 * linha recusada.
 */
export type LinhaPlanilha = { codigo: string; quantidade: string };

export function lerPlanilha(nome: string, bytes: Uint8Array): LinhaPlanilha[] {
  const linhas = nome.toLowerCase().endsWith(".csv") ? lerCsv(strFromU8(bytes)) : lerXlsx(bytes);
  return paraCodigoEQuantidade(linhas);
}

type Celula = string | number | null;

/* ------------------------------------------------------------------ CSV */
function lerCsv(texto: string): Celula[][] {
  const limpas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!limpas.length) return [];
  // O separador é o que mais aparece na primeira linha: ponto e vírgula no
  // Excel brasileiro, vírgula no resto do mundo.
  const cab = limpas[0];
  const sep = [";", "\t", ","].sort((a, b) => cab.split(b).length - cab.split(a).length)[0];
  return limpas.map((l) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
}

/* ----------------------------------------------------------------- XLSX */
function lerXlsx(bytes: Uint8Array): Celula[][] {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = unzipSync(bytes);
  } catch {
    throw new Error("O arquivo não é uma planilha .xlsx válida.");
  }

  const texto = (caminho: string) => (arquivos[caminho] ? strFromU8(arquivos[caminho]) : "");

  const compartilhadas: string[] = [];
  for (const si of texto("xl/sharedStrings.xml").match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    const partes = si.match(/<t[^>]*>[\s\S]*?<\/t>/g) ?? [];
    compartilhadas.push(partes.map((t) => desescapar(t.replace(/<[^>]+>/g, ""))).join(""));
  }

  // A primeira aba é a que o workbook lista primeiro, não necessariamente a sheet1.
  const workbook = texto("xl/workbook.xml");
  const rels = texto("xl/_rels/workbook.xml.rels");
  const rid = workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  const alvo = rid ? rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`))?.[1] : undefined;
  const caminho = alvo ? `xl/${alvo.replace(/^\/?xl\//, "")}` : "xl/worksheets/sheet1.xml";
  const aba = texto(caminho) || texto("xl/worksheets/sheet1.xml");
  if (!aba) throw new Error("A planilha não tem nenhuma aba com dados.");

  const linhas: Celula[][] = [];
  for (const row of aba.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
    const linha: Celula[] = [];
    for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
      const ref = c.match(/\br="([A-Z]+)\d+"/)?.[1];
      const tipo = c.match(/\bt="([^"]+)"/)?.[1];
      const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const inline = c.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/)?.[1];
      let valor: Celula = null;
      if (tipo === "s" && v !== undefined) valor = compartilhadas[Number(v)] ?? "";
      else if (tipo === "inlineStr") valor = desescapar(inline ?? "");
      else if (tipo === "str") valor = desescapar(v ?? "");
      else if (v !== undefined) valor = Number.isNaN(Number(v)) ? desescapar(v) : Number(v);
      linha[ref ? coluna(ref) : linha.length] = valor;
    }
    linhas.push(Array.from(linha, (x) => x ?? null));
  }
  return linhas;
}

function coluna(letras: string) {
  return letras.split("").reduce((n, l) => n * 26 + (l.charCodeAt(0) - 64), 0) - 1;
}

function desescapar(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
}

/* ---------------------------------------------- código e quantidade */
const CAB_CODIGO = /^(c[oó]digo|codigo|sku|c[oó]d\.?)$/i;
const CAB_QTD = /^(quantidade|qtd\.?|qtde\.?|estoque|saldo)$/i;

function paraCodigoEQuantidade(linhas: Celula[][]): LinhaPlanilha[] {
  // Procura o cabeçalho nas primeiras linhas; sem cabeçalho reconhecível, vale
  // coluna A = código e coluna B = quantidade.
  let colCod = 0;
  let colQtd = 1;
  let inicio = 0;
  for (let i = 0; i < Math.min(linhas.length, 5); i++) {
    const textos = linhas[i].map((c) => String(c ?? "").trim());
    const a = textos.findIndex((t) => CAB_CODIGO.test(t));
    const b = textos.findIndex((t) => CAB_QTD.test(t));
    if (a >= 0 && b >= 0) {
      colCod = a;
      colQtd = b;
      inicio = i + 1;
      break;
    }
  }

  const saida: LinhaPlanilha[] = [];
  for (const l of linhas.slice(inicio)) {
    const codigo = String(l[colCod] ?? "").trim();
    if (!codigo) continue;
    saida.push({ codigo, quantidade: normalizarQuantidade(l[colQtd]) });
  }
  return saida;
}

/** 184 → "184"; "184,0000" → "184"; "1,5" fica "1,5" para o banco recusar. */
function normalizarQuantidade(v: Celula): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  const t = v.trim().replace(/\s/g, "");
  const inteiro = t.match(/^(\d+)(?:[.,]0+)?$/);
  return inteiro ? inteiro[1] : t;
}
