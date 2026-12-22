import Link from "next/link";
import { Gate } from "@/components/gate";
export default function NotFound() {
  return <Gate title="Nicht da" text="Diese Seite gibt es nicht, oder der Beweis wurde zurückgezogen."><Link className="btn inverse" href="/">Zum Feed</Link></Gate>;
}
