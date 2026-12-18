"use client";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {useAuth} from "../hooks/useAuth";
import {useRouter} from "next/navigation";

export function AuthRequiredDialog() {
  const {isAuthModalOpen, openAuthModal} = useAuth();
  const router = useRouter();
  return (
    <Dialog open={isAuthModalOpen} onOpenChange={openAuthModal}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sign in required</DialogTitle>
          <DialogDescription>
            You need an account to access this feature. Log in or create a free
            account to continue.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => router.push("/register")}
          >
            Create an account
          </Button>
          <Button onClick={() => router.push("/login")}>Log in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
