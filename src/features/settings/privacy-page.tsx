import { useSetPrivacy, useSocialMe, type SocialPrivacy } from '@/features/social/social'
import { useMessages } from '@/lib/i18n'
import { privacyMessages } from './messages'
import { Section, SelectField, SettingsPage, SettingsPending, SwitchField } from './fields'

/** The user's privacy choices, kept on the Lumio server (which also enforces them). */
export function PrivacyPage() {
  const t = useMessages(privacyMessages)
  const me = useSocialMe()
  const save = useSetPrivacy()
  if (!me.data) {
    return (
      <SettingsPage title={t.title}>
        <SettingsPending error={me.isError} onRetry={() => void me.refetch()} rows={4} />
      </SettingsPage>
    )
  }
  const privacy = me.data.privacy as SocialPrivacy
  const toggle = (key: Exclude<keyof SocialPrivacy, 'reviews' | 'recommendFrom'>) => (checked: boolean) => save.mutate({ [key]: checked })
  return (
    <SettingsPage title={t.title} description={t.description}>
      <Section title={t.profile} scope="account">
        <SwitchField id="privacy-playlists" label={t.showPlaylists} hint={t.showPlaylistsHint} checked={privacy.showPlaylists} onChange={toggle('showPlaylists')} />
        <SwitchField id="privacy-following" label={t.showFollowing} hint={t.showFollowingHint} checked={privacy.showFollowing} onChange={toggle('showFollowing')} />
        <SwitchField id="privacy-followers" label={t.showFollowers} hint={t.showFollowersHint} checked={privacy.showFollowers} onChange={toggle('showFollowers')} />
      </Section>
      <Section title={t.activity} scope="account">
        <SwitchField id="privacy-activity" label={t.shareActivity} hint={t.shareActivityHint} checked={privacy.shareActivity} onChange={toggle('shareActivity')} />
        <SwitchField id="privacy-taste" label={t.shareTaste} hint={t.shareTasteHint} checked={privacy.shareTaste !== false} onChange={toggle('shareTaste')} />
      </Section>
      <Section title={t.reviews} scope="account">
        <SelectField
          id="privacy-reviews"
          label={t.reviewsVisibility}
          hint={t.reviewsVisibilityHint}
          value={privacy.reviews ?? 'public'}
          options={[
            { value: 'public', label: t.reviewsPublic },
            { value: 'friends', label: t.reviewsFriends },
            { value: 'private', label: t.reviewsPrivate },
          ]}
          onChange={(reviews) => save.mutate({ reviews })}
        />
        <SelectField
          id="privacy-recommend"
          label={t.recommendFrom}
          hint={t.recommendFromHint}
          value={privacy.recommendFrom ?? 'following'}
          options={[
            { value: 'everyone', label: t.recommendEveryone },
            { value: 'following', label: t.recommendFollowing },
            { value: 'friends', label: t.recommendFriends },
            { value: 'nobody', label: t.recommendNobody },
          ]}
          onChange={(recommendFrom) => save.mutate({ recommendFrom })}
        />
      </Section>
    </SettingsPage>
  )
}
