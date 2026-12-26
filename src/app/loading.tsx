/** Holds the page's shape while its data arrives. */
export default function Loading() {
  return (
    <div className="wrap min-h-[70vh] py-14" role="status" aria-label="Loading">
      <div className="hold h-12 w-2/3 max-w-xl" />
      <div className="hold mt-5 h-6 w-1/2 max-w-md" />
      <div className="mt-12 grid grid-cols-2 gap-6 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="hold aspect-square" />)}</div>
    </div>
  );
}
