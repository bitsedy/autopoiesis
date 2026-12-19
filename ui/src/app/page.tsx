import { loadLineagePayload } from "@/lib/autopoiesis";
import { MissionControl } from "@/components/MissionControl";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialData = loadLineagePayload();
  return <MissionControl initialData={initialData} />;
}
