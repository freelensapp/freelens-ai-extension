import { Renderer } from "@freelensapp/extensions";

const { K8sApi } = Renderer;

type KubeObjectClass = Parameters<typeof K8sApi.menuItemFor<Renderer.K8sApi.KubeObject>>[0];

// The built-in kinds whose menu has "Ask AI", events aside. Secret is left
// out on purpose: the dialog has the agent read the manifest, and the tools leave
// the values out of that of a Secret.
//
// `menuItemFor` takes a single API version from the class, so a kind that the
// host reads in the version the cluster prefers needs its versions here.
export const builtInKinds: readonly (readonly [KubeObjectClass, apiVersions?: readonly string[]])[] = [
  [K8sApi.Pod],
  [K8sApi.Deployment],
  [K8sApi.DaemonSet],
  [K8sApi.StatefulSet],
  [K8sApi.ReplicaSet],
  [K8sApi.ReplicationController],
  [K8sApi.Job],
  [K8sApi.CronJob],
  [K8sApi.Node],
  [K8sApi.Namespace],
  [K8sApi.ConfigMap],
  [K8sApi.ResourceQuota],
  [K8sApi.LimitRange],
  [K8sApi.HorizontalPodAutoscaler, ["autoscaling/v2", "autoscaling/v2beta2", "autoscaling/v2beta1", "autoscaling/v1"]],
  [K8sApi.VerticalPodAutoscaler],
  [K8sApi.PodDisruptionBudget, ["policy/v1", "policy/v1beta1"]],
  [K8sApi.PriorityClass],
  [K8sApi.RuntimeClass],
  [K8sApi.Lease],
  [K8sApi.MutatingWebhookConfiguration],
  [K8sApi.ValidatingWebhookConfiguration],
  [K8sApi.MutatingAdmissionPolicy],
  [K8sApi.MutatingAdmissionPolicyBinding],
  [K8sApi.ValidatingAdmissionPolicy],
  [K8sApi.ValidatingAdmissionPolicyBinding],
  [K8sApi.Service],
  [K8sApi.Endpoints],
  [K8sApi.EndpointSlice],
  [K8sApi.Ingress],
  [K8sApi.IngressClass],
  [K8sApi.NetworkPolicy],
  [K8sApi.PersistentVolumeClaim],
  [K8sApi.PersistentVolume],
  [K8sApi.StorageClass],
  [K8sApi.VolumeAttachment],
  [K8sApi.ServiceAccount],
  [K8sApi.Role],
  [K8sApi.RoleBinding],
  [K8sApi.ClusterRole],
  [K8sApi.ClusterRoleBinding],
  [K8sApi.CertificateSigningRequest],
  [K8sApi.CustomResourceDefinition],
];
