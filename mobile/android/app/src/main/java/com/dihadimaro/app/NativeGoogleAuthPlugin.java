package com.dihadimaro.app;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId", "");
        if (serverClientId == null || serverClientId.isEmpty()) {
            call.reject("Missing serverClientId for Google Sign-In.");
            return;
        }
        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(serverClientId)
                .requestEmail()
                .build();
        GoogleSignInClient client = GoogleSignIn.getClient(getActivity(), gso);
        // Sign out first so the native in-app account chooser always appears
        client.signOut().addOnCompleteListener(getActivity(), task -> {
            Intent signInIntent = client.getSignInIntent();
            startActivityForResult(call, signInIntent, "handleSignInResult");
        });
    }

    @ActivityCallback
    private void handleSignInResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_CANCELED && data == null) {
            call.reject("Google Sign-In cancelled.");
            return;
        }
        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(data);
        try {
            GoogleSignInAccount account = task.getResult(ApiException.class);
            String idToken = account.getIdToken();
            if (idToken == null || idToken.isEmpty()) {
                call.reject("Google Sign-In succeeded but no ID token was returned. Check Android OAuth client & SHA-1 in Google Cloud Console.");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("idToken", idToken);
            if (account.getEmail() != null) ret.put("email", account.getEmail());
            if (account.getDisplayName() != null) ret.put("displayName", account.getDisplayName());
            call.resolve(ret);
        } catch (ApiException e) {
            int code = e.getStatusCode();
            if (code == 12501 || code == 12502) {
                call.reject("CANCELLED");
                return;
            }
            call.reject("Google Sign-In failed (code " + code + "): " + e.getMessage());
        }
    }
}
