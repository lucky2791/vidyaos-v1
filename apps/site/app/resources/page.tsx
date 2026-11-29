import { CategoryChips, PostList } from '@/components/PostList';
import { PageHead } from '@/components/ui';
import { allPosts } from '@/lib/posts';
import { meta } from '@/lib/seo';

export const metadata = meta('/resources', 'Guides for school managements', 'Practical articles on school fees, attendance, parents, data protection and moving to school software.');

export default function Resources() {
  return (
    <>
      <PageHead title="What can help your school run better?" summary="Practical guides on fees, attendance, parents, compliance and getting started, from the Ethersoftex team." />
      <div className="wrap section">
        <CategoryChips />
        <PostList posts={allPosts()} />
      </div>
    </>
  );
}
