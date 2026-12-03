import { redirect } from "next/navigation";

/** O endereço antigo da Importação: agora ela é uma aba da página da conta. */
export default async function Antigo({ params }: { params: Promise<{ conta: string }> }) {
  const { conta } = await params;
  redirect(`/integracao/conta/${conta}?aba=importacao`);
}
