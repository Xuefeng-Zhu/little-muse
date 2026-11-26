import { PageHeader, EmptyState } from './ui';

export function BigEmpty({ title }: { title: string }) {
  return (
    <div className="page-scroll">
      <PageHeader title={title} />
      <EmptyState message="Coming soon — this screen ships in part 2." />
    </div>
  );
}
