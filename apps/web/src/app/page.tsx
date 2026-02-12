import Link from "next/link";

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b px-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">Surety Bond Default Registry</h1>
        <div className="flex gap-4">
          <Link
            href="/sign-in"
            className="px-4 py-2 text-sm font-medium rounded-md border hover:bg-gray-50"
          >
            Sign In
          </Link>
          <Link
            href="/sign-up"
            className="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700"
          >
            Request Access
          </Link>
        </div>
      </header>
      <main className="flex-1 flex items-center justify-center px-6">
        <div className="max-w-2xl text-center">
          <h2 className="text-4xl font-bold tracking-tight mb-4">
            Verified bond default reporting for the surety industry
          </h2>
          <p className="text-lg text-gray-600 mb-8">
            Search contractor history before issuing new bonds. Report
            substantiated claims, defaults, and cancellations to a secure,
            industry-wide exchange.
          </p>
          <div className="flex gap-4 justify-center">
            <Link
              href="/sign-up"
              className="px-6 py-3 text-base font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700"
            >
              Get Started
            </Link>
            <Link
              href="/dispute"
              className="px-6 py-3 text-base font-medium rounded-md border hover:bg-gray-50"
            >
              Submit a Dispute
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
