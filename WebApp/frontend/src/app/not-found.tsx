import Link from "next/link";
export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <div className="font-mono text-2xl text-plant-muted">404</div>
      <Link href="/" className="text-lvl-info underline">Back to overview</Link>
    </div>
  );
}
