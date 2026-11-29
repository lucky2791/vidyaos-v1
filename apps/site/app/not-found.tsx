import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap section text-center">
      <p className="text-6xl font-extrabold text-brand">404</p>
      <h1 className="mt-4 text-2xl">This page does not exist</h1>
      <p className="mt-2 text-slate-600">The address may be old or mistyped.</p>
      <Link href="/" className="btn-primary mt-6">Go to the home page</Link>
    </div>
  );
}
