import { ProfileOverlay } from '#components/mao/profile-overlay'
import { createFileRoute } from '@tanstack/react-router'
import { logout } from '../../../api/generated/clients/logout'

export const Route = createFileRoute('/_home/profile/')({
    component: RouteComponent,
})

function RouteComponent() {
    const navigate = Route.useNavigate()
    return <>
        <ProfileOverlay
            open={true}
            onOpenChange={(v) => {
                if (!v) {
                    navigate({
                        to: '/'
                    })
                }
            }}
            onSwitchProfile={() => void navigate({ to: '/profiles' })}
            onSignOut={() => void logout()}
        />
    </>
}
