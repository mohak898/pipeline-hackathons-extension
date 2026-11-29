import AddClient from './AddClient';

export const metadata = { title: 'Add a hackathon — Pipeline' };

/** Share target: the installed app receives links shared from other apps. */
export default async function AddPage({ searchParams }) {
  const { url = '', text = '', title = '' } = await searchParams;
  // Many apps put the link inside `text` ("Check this out https://…").
  const found = [url, text, title].join(' ').match(/https?:\/\/[^\s"'<>]+/);
  return <AddClient link={found ? found[0].replace(/[).,]+$/, '') : ''} />;
}
