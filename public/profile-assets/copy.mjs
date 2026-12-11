export const copy = {
  ja: {
    profile: 'プロフィール', admin: 'プロフィール編集',
    share: 'プロフィールを共有', qr: 'プロフィールのURLを開くQRコード', copy: 'URLをコピー',
    copied: 'URLをコピーしました', copyError: 'URLを選択してコピーしてください',
    unpublished: 'このプロフィールはまだ公開されていません', unavailable: 'プロフィールを表示できません。時間をおいて再度お試しください',
    noLinks: '公開中のリンクはありません', loading: 'プロフィールを読み込み中…', retry: '再試行',
    name: '表示名', bio: 'ひとこと（任意）', image: 'プロフィール画像のURL（任意）',
    links: 'リンク', add: 'リンクを追加', empty: 'リンクを追加すると、ここで編集できます',
    label: 'リンク名', url: 'リンク先URL', icon: 'アイコンのURL（任意）', visible: '公開する',
    up: '上へ移動', down: '下へ移動', drag: 'ドラッグして移動', remove: '削除', undo: '削除を元に戻す',
    untitled: '名前未入力のリンク', removed: 'リンクを削除しました', moved: 'リンクの順番を変更しました',
    preview: '公開プレビュー', close: '編集に戻る', publish: '保存して公開', publishing: '公開中…',
    published: '変更を公開しました', updated: '未公開の変更があります', unchanged: '公開済み',
    first: '初回公開前', scope: '表示名、ひとこと、画像、「公開する」を選んだリンクが、URLを知っている誰でも見られる状態になります',
    required: '入力してください', https: 'https:// で始まるURLを入力してください',
    invalid: '入力内容を確認してください', loadError: '読み込めませんでした。接続を確認して再試行してください',
    saveError: '公開結果を確認できませんでした。接続を確認してもう一度お試しください',
    authError: '利用できる管理セッションがありません。別のタブで管理画面にサインインしてから再試行してください',
    conflict: '別の編集で公開内容が更新されました。最新の内容を読み込むと、このタブの変更は破棄されます',
    latest: '変更を破棄して最新を読み込む', limit: 'リンクは30件まで追加できます',
  },
  en: {
    profile: 'Profile', admin: 'Edit profile',
    share: 'Share profile', qr: 'QR code for the profile URL', copy: 'Copy URL',
    copied: 'URL copied', copyError: 'Select and copy the URL',
    unpublished: 'This profile has not been published yet', unavailable: 'Unable to display the profile. Try again later',
    noLinks: 'There are no published links', loading: 'Loading profile…', retry: 'Try again',
    name: 'Display name', bio: 'Short bio (optional)', image: 'Profile image URL (optional)',
    links: 'Links', add: 'Add link', empty: 'Add a link to edit it here',
    label: 'Link label', url: 'Destination URL', icon: 'Icon URL (optional)', visible: 'Show on profile',
    up: 'Move up', down: 'Move down', drag: 'Drag to reorder', remove: 'Remove', undo: 'Undo removal',
    untitled: 'Untitled link', removed: 'Link removed', moved: 'Link order updated',
    preview: 'Preview publication', close: 'Back to editing', publish: 'Save and publish', publishing: 'Publishing…',
    published: 'Changes published', updated: 'Unpublished changes', unchanged: 'Published',
    first: 'Awaiting first publication', scope: 'Your name, bio, image, and visible links will be available to anyone with the profile URL',
    required: 'Enter a value', https: 'Enter a URL starting with https://',
    invalid: 'Check the highlighted fields', loadError: 'Could not load the profile. Check your connection and try again',
    saveError: 'Could not confirm publication. Check your connection and try again',
    authError: 'Your admin session is unavailable. Sign in to the editor in a separate tab, then try again',
    conflict: 'Another editor published changes. Loading the latest profile will discard changes in this tab',
    latest: 'Discard changes and load latest', limit: 'You can add up to 30 links',
  },
};

export function resolveLocale(language) {
  const base = language?.toLowerCase().split('-')[0];
  return base === 'en' ? 'en' : 'ja';
}
