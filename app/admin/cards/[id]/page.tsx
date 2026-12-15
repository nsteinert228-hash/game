import { CardDetail } from "./CardDetail";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CardDetail id={(await params).id} />;
}
