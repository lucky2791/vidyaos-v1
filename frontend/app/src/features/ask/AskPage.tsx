import { Card } from '@/ui';
import { Page } from '@/layout/Shell';
import { AskChat } from './AskChat';

export default function AskPage() {
  return (
    <Page title="Ask Vidya" sub="Questions about attendance, fees and results">
      <div className="ask-page"><Card><AskChat /></Card></div>
    </Page>
  );
}
