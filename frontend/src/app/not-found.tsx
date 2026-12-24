import Link from 'next/link';

export default function NotFound() {
  return (
    <main style={{ padding: 'var(--space-7) var(--space-4)', textAlign: 'center' }}>
      <h1>Page not found</h1>
      <p>The page you asked for does not exist or you do not have access to it.</p>
      <Link href="/projects">Go to projects</Link>
    </main>
  );
}
